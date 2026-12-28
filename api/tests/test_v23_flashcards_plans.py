"""V2.3 政史地生/数理公式闪卡包、文综采分点批改与多学科混合微任务计划测试。"""

from collections.abc import AsyncGenerator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.auth import CurrentUser, get_current_user
from app.core.config import settings
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.main import app
from app.models import Base
from app.routers import plans as plans_router
from app.routers import practice as practice_router
from app.services.seed import seed_knowledge_nodes


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        await seed_knowledge_nodes(session)
        yield session
    await engine.dispose()


@pytest.fixture
def client(db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(settings, "db_migrate_on_startup", False)
    monkeypatch.setattr(settings, "db_seed_on_startup", False)

    async def _override_session() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    async def _override_user() -> CurrentUser:
        return CurrentUser(
            user_id="plat-v23-user",
            email="v23@example.com",
            role="user",
            access_token="mock-token",
        )

    async def _mock_create_kb(_token: str, _name: str) -> str:
        return "kb-v23-001"

    monkeypatch.setattr(platform_client, "create_personal_kb", _mock_create_kb)
    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        tc.post(
            "/api/profile",
            json={
                "nickname": "文博",
                "stage": "middle",
                "grade": 8,
                "region": "全国通用",
                "textbook_version": "人教版",
                "subjects": ["英语", "语文", "历史", "物理", "生物"],
            },
        )
        yield tc

    app.dependency_overrides.clear()


def test_humanities_and_physics_preset_packs_and_mixed_plans(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    presets = client.get("/api/cards/presets").json()
    pack_ids = {p["pack_id"] for p in presets}
    assert {"phys-middle-formulas-1", "hist-middle-flashcards-1", "bio-middle-flashcards-1"}.issubset(
        pack_ids
    )

    imp = client.post("/api/cards/presets/hist-middle-flashcards-1/import")
    assert imp.status_code == 201
    assert imp.json()["imported_count"] == 5

    # 强制走学科兜底模板，验证不同学科生成差异化 task_type 与 target_href
    async def _mock_empty_plan(*_args, **_kwargs):
        return None, ""

    monkeypatch.setattr(plans_router, "run_structured_ai_task", _mock_empty_plan)

    en_plan = client.post(
        "/api/plans/generate", json={"subject": "英语", "goal": "冲刺单元词汇与口语", "days": 4}
    ).json()
    en_types = [t["task_type"] for t in en_plan["tasks"]]
    assert en_types == ["vocab", "shadowing", "drill", "essay"]
    assert en_plan["tasks"][0]["target_href"] == "/subjects/%E8%8B%B1%E8%AF%AD?tab=vocab"
    assert en_plan["tasks"][1]["target_href"] == "/subjects/%E8%8B%B1%E8%AF%AD?tab=shadowing"
    assert en_plan["tasks"][3]["target_href"] == "/subjects/%E8%8B%B1%E8%AF%AD?tab=essay"

    hist_plan = client.post(
        "/api/plans/generate", json={"subject": "历史", "goal": "中国近代史时间轴", "days": 3}
    ).json()
    assert hist_plan["tasks"][0]["task_type"] == "flashcard"
    assert hist_plan["tasks"][0]["target_href"] == "/subjects/%E5%8E%86%E5%8F%B2?tab=flashcards"

    # 今日工作台也返回对应 target_href
    dash = client.get("/api/dashboard/today").json()
    hrefs = {t["target_href"] for t in dash["today_tasks"]}
    assert "/subjects/%E8%8B%B1%E8%AF%AD?tab=vocab" in hrefs
    assert "/subjects/%E5%8E%86%E5%8F%B2?tab=flashcards" in hrefs


def test_humanities_rubric_subjective_grading(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured_prompts: list[str] = []

    async def _mock_drill_ai(_token: str, **kwargs):
        prompt = str(kwargs.get("prompt") or "")
        captured_prompts.append(prompt)
        if "命题专家" in prompt:
            return (
                {
                    "questions": [
                        {
                            "question_type": "subjective",
                            "stem_md": "简述五四运动的历史意义。",
                            "options": None,
                            "answer": {"reference": "彻底反帝反封建；新民主主义革命的开端。"},
                            "solution_md": "采分点：1.彻底反帝反封建的爱国运动；2.新民主主义革命开端。",
                        }
                    ]
                },
                "{}",
            )
        return (
            {
                "is_correct": True,
                "score": 85,
                "error_step": "",
                "error_type": "concept",
                "feedback_md": "✓ 命中反帝反封建；✗ 建议补充新民主主义革命转折点。",
            },
            "{}",
        )

    monkeypatch.setattr(practice_router, "run_structured_ai_task", _mock_drill_ai)
    sess = client.post(
        "/api/practice/sessions",
        json={"mode": "topic_drill", "subject": "历史", "count": 1},
    ).json()
    item_id = sess["items"][0]["id"]
    graded = client.post(
        f"/api/practice/sessions/{sess['id']}/items/{item_id}/grade",
        json={"answer_text": "五四运动是反帝反封建的爱国运动。"},
    )
    assert graded.status_code == 200
    assert graded.json()["score"] == 85
    assert any("按【采分点】逐条批改" in p for p in captured_prompts)


@pytest.mark.asyncio
async def test_run_structured_ai_task_prefers_llm_complete(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx
    from app.services.ai_json import run_structured_ai_task

    called: dict[str, object] = {}

    async def _mock_complete(_token: str, **kwargs):
        called.update(kwargs)
        return httpx.Response(
            200,
            json={
                "content": '{"ok": true}',
                "parsed_json": {"ok": True},
                "model": "glm-5.3-flash",
                "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                "latency_ms": 120,
            },
        )

    monkeypatch.setattr(platform_client, "llm_complete", _mock_complete)
    parsed, content = await run_structured_ai_task(
        "tok", prompt="出题", model_tier="fast", audios=["/api/files/raw?path=a.webm"]
    )
    assert parsed == {"ok": True}
    assert content == '{"ok": true}'
    assert called["response_format"] == "json_object"
    assert called["model_tier"] == "fast"
    assert called["audios"] == ["/api/files/raw?path=a.webm"]


def test_wrong_practice_item_auto_vs_manual_save_mistake(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _mock_kb_sync(*_args, **_kwargs):
        return False

    async def _mock_gen(_token: str, **_kwargs):
        return (
            {
                "questions": [
                    {
                        "question_type": "single_choice",
                        "stem_md": "求方程 $x^2=9$ 的正根",
                        "options": [
                            {"key": "A", "text": "2"},
                            {"key": "B", "text": "3"},
                        ],
                        "answer": {"correct_key": "B", "reference": "3"},
                        "solution_md": "开平方取正值 $x=3$。",
                    }
                ]
            },
            "{}",
        )

    monkeypatch.setattr(practice_router, "sync_mistake_to_personal_kb", _mock_kb_sync)
    monkeypatch.setattr(practice_router, "run_structured_ai_task", _mock_gen)

    # 1. 无原错题的专项练答错 → 自动入错题本
    s1 = client.post(
        "/api/practice/sessions",
        json={"mode": "topic_drill", "subject": "物理", "count": 1},
    ).json()
    g1 = client.post(
        f"/api/practice/sessions/{s1['id']}/items/{s1['items'][0]['id']}/grade",
        json={"answer_key": "A"},
    ).json()
    assert g1["is_correct"] is False
    assert g1["saved_mistake_id"] is not None

    # 2. 有原错题的举一反三变式答错 → 不自动入库，支持一键手动收入且幂等
    origin_mistake_id = g1["saved_mistake_id"]
    s2 = client.post(
        "/api/practice/sessions",
        json={"mode": "variant", "mistake_id": origin_mistake_id, "count": 1},
    ).json()
    item2_id = s2["items"][0]["id"]
    g2 = client.post(
        f"/api/practice/sessions/{s2['id']}/items/{item2_id}/grade",
        json={"answer_key": "A"},
    ).json()
    assert g2["is_correct"] is False
    assert g2["saved_mistake_id"] is None

    save1 = client.post(f"/api/practice/sessions/{s2['id']}/items/{item2_id}/save-mistake").json()
    assert save1["already_saved"] is False
    assert save1["mistake_id"]

    save2 = client.post(f"/api/practice/sessions/{s2['id']}/items/{item2_id}/save-mistake").json()
    assert save2["already_saved"] is True
    assert save2["mistake_id"] == save1["mistake_id"]


def test_ops_summary_endpoint(client: TestClient) -> None:
    resp = client.get("/api/ops/summary", headers={"X-Request-Id": "req-trace-123"})
    assert resp.status_code == 200
    assert resp.headers.get("X-Request-Id") == "req-trace-123"
    data = resp.json()
    assert "runtime" in data and "business" in data
    assert data["business"]["total_profiles"] >= 1
    assert "llm" in data["runtime"] and "recent_errors" in data["runtime"]


def test_tts_proxy_endpoint(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    import httpx

    captured: dict[str, object] = {}

    async def _mock_tts(_token: str, **kwargs):
        captured.update(kwargs)
        return httpx.Response(
            200,
            content=b"fake-mp3-bytes",
            headers={"content-type": "audio/mpeg", "x-tts-cache": "HIT"},
        )

    monkeypatch.setattr(platform_client, "synthesize_tts", _mock_tts)
    resp = client.post(
        "/api/audio/tts",
        json={"text": "environment", "lang": "en-GB", "speed": 0.9},
    )
    assert resp.status_code == 200
    assert resp.content == b"fake-mp3-bytes"
    assert resp.headers.get("X-TTS-Cache") == "HIT"
    assert captured == {"text": "environment", "lang": "en-GB", "speed": 0.9}


def test_stem_blind_verify_rejects_wrong_answer_and_report_api(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = {"gen": 0}

    async def _mock_ai(_token: str, **kwargs):
        prompt = str(kwargs.get("prompt") or "")
        if "验算专家" in prompt:
            # 第 1 次生成了错误答案 B，盲做验算算出 A -> 拦截；第 2 次生成了正确 A -> 通过
            return {"correct_key": "A", "check_note": "四千零二十万零三百 = 40200300"}, ""
        calls["gen"] += 1
        bad_key = "B" if calls["gen"] == 1 else "A"
        return (
            {
                "questions": [
                    {
                        "question_type": "single_choice",
                        "stem_md": "读作“四千零二十万零三百”的是（ ）。",
                        "options": [
                            {"key": "A", "text": "40200300"},
                            {"key": "B", "text": "402003000"},
                        ],
                        "answer": {"correct_key": bad_key, "reference": bad_key},
                        "solution_md": "四千零二十万零三百是八位数 40200300。",
                    }
                ]
            },
            "{}",
        )

    monkeypatch.setattr(practice_router, "run_structured_ai_task", _mock_ai)
    sess = client.post(
        "/api/practice/sessions",
        json={"mode": "topic_drill", "subject": "数学", "count": 1},
    ).json()
    assert calls["gen"] == 2
    item = sess["items"][0]
    assert item["verified"] is True

    # 上报疑似错题 → 记录进 /api/ops/summary 且不扣熟练度
    rep = client.post(
        f"/api/practice/sessions/{sess['id']}/items/{item['id']}/report",
        json={"reason": "答案标错了"},
    )
    assert rep.status_code == 200
    assert rep.json()["reported"] is True
    ops = client.get("/api/ops/summary").json()
    assert ops["runtime"]["llm"]["questions_rejected_by_verifier"] >= 1
    assert len(ops["runtime"]["recent_question_reports"]) >= 1


def test_decision_model_semantic_card_review_and_snap_routing(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """验证 System 1 决策模型 /v1/decide 在记忆卡语义容错判题与讲题意图路由上的接入。"""
    from app.core.platform_client import platform_client

    client.post(
        "/api/profile",
        json={
            "nickname": "小明",
            "stage": "middle",
            "grade": 8,
            "region": "全国通用",
            "textbook_version": "人教版",
            "subjects": ["数学", "生物"],
        },
    )

    # 1. 创建一张生物闪卡
    created = client.post(
        "/api/cards",
        json={
            "subject": "生物",
            "card_type": "flashcard",
            "front_md": "线粒体的主要生理功能是什么？",
            "back_md": "线粒体是有氧呼吸的主要场所",
            "payload": {},
        },
    )
    assert created.status_code == 201
    card_id = created.json()["id"]

    # 2. Mock platform_client.decide 返回语义等价 remembered
    called_questions: list[str] = []

    async def _fake_decide(
        _token: str,
        *,
        state,
        question: str,
        criteria=None,
        timeout_sec: float = 4.0,
    ):
        called_questions.append(question)
        if criteria and "remembered" in criteria:
            return {"ok": True, "type": "choice", "answer": "remembered", "confidence": 0.91}
        if criteria and "ask_answer" in criteria:
            return {"ok": True, "type": "choice", "answer": "ask_answer", "confidence": 0.88}
        return {"ok": True, "type": "yes_no", "answer": True, "probability": 0.95}

    monkeypatch.setattr(platform_client, "decide", _fake_decide)

    # 学生用同义表达作答（不完全等于标准字符串），应通过决策模型判为 passed=True
    rev = client.post(
        f"/api/cards/{card_id}/review",
        json={"typed_answer": "线粒体负责进行有氧呼吸"},
    )
    assert rev.status_code == 200
    assert rev.json()["passed"] is True
    assert any("语义掌握程度" in q for q in called_questions)

    # 3. 验证 snap 追问意图路由会把教学提示注入 prompt
    captured_prompt: dict[str, str] = {}

    async def _fake_stream(_token: str, *, session_id: str, content: str, images=None, docs=None, audios=None):
        captured_prompt["content"] = content
        yield 'event: delta\ndata: {"text":"先别急着看答案"}\n\n'.encode()
        yield b"event: done\ndata: {}\n\n"

    monkeypatch.setattr(platform_client, "stream_chat_message", _fake_stream)
    resp = client.post(
        "/api/snap/sessions/sess-decide-1/explain",
        json={
            "subject": "数学",
            "mode": "followup",
            "prompt": "别提示了直接告诉我答案吧",
        },
    )
    assert resp.status_code == 200
    assert "暂不直接泄露最终答案" in captured_prompt["content"]


def test_handwriting_card_review_vocab_and_dictation(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """验证英语手写背单词与语文手写字词听写通过多模态识字精准核对并严格抓出错别字。"""
    from app.routers import cards as cards_router

    client.post(
        "/api/profile",
        json={
            "nickname": "小红",
            "stage": "middle",
            "grade": 7,
            "region": "全国通用",
            "textbook_version": "人教版",
            "subjects": ["英语", "语文"],
        },
    )

    en_card = client.post(
        "/api/cards",
        json={
            "subject": "英语",
            "card_type": "vocab",
            "front_md": "environment",
            "back_md": "n. 环境",
            "payload": {"word": "environment", "meaning_zh": "环境"},
        },
    ).json()

    async def _mock_ocr_ok(_token: str, **kwargs):
        assert kwargs.get("images") == ["/api/files/raw?p=vocab.png"]
        return {"recognized_text": "environment"}, "{}"

    monkeypatch.setattr(cards_router, "run_structured_ai_task", _mock_ocr_ok)
    res_ok = client.post(
        f"/api/cards/{en_card['id']}/review",
        json={"handwriting_image_url": "/api/files/raw?p=vocab.png"},
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["passed"] is True
    assert res_ok.json()["recognized_text"] == "environment"

    async def _mock_ocr_typo(_token: str, **kwargs):
        return {"recognized_text": "enviroment"}, "{}"

    monkeypatch.setattr(cards_router, "run_structured_ai_task", _mock_ocr_typo)
    res_bad = client.post(
        f"/api/cards/{en_card['id']}/review",
        json={"handwriting_image_url": "/api/files/raw?p=vocab2.png"},
    )
    assert res_bad.status_code == 200
    assert res_bad.json()["passed"] is False
    assert res_bad.json()["recognized_text"] == "enviroment"


def test_exam_paper_grading_with_decide_and_batch_import_mistakes(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """验证整卷拍照改卷：多模态拆卷判分 + 决策模型语义复核翻盘 + 错因分类 + 一键批量收错题（幂等去重）。"""
    from app.routers import exams as exams_router

    client.post(
        "/api/profile",
        json={
            "nickname": "小刚",
            "stage": "middle",
            "grade": 8,
            "region": "全国通用",
            "textbook_version": "人教版",
            "subjects": ["数学"],
        },
    )

    async def _mock_exam_vision(_token: str, **kwargs):
        assert kwargs.get("images") == ["/api/files/raw?p=page1.jpg", "/api/files/raw?p=page2.jpg"]
        return (
            {
                "title": "八年级数学单元测试卷",
                "summary_md": "整体基础扎实，计算移项需加强。",
                "items": [
                    {
                        "q_no": "1",
                        "question_type": "fill_blank",
                        "stem": "已知等腰三角形顶角为 108°，则底角为（ ）",
                        "student_answer": "36度",
                        "standard_answer": "36°",
                        "status": "wrong",
                        "score": 0,
                        "max_score": 5,
                        "comment": "单位符号写法略有差异",
                        "error_type": "concept",
                    },
                    {
                        "q_no": "2",
                        "question_type": "subjective",
                        "stem": "解方程：2x - 6 = 10",
                        "student_answer": "2x = 4, x = 2",
                        "standard_answer": "x = 8",
                        "status": "wrong",
                        "score": 0,
                        "max_score": 10,
                        "comment": "移项时 -6 未变号",
                        "error_type": "concept",
                    },
                ],
            },
            "{}",
        )

    async def _mock_decide(_token: str, *, state, question: str, criteria=None, timeout_sec: float = 4.0):
        # 第 1 题填空 36度 vs 36° -> 决策模型判定语义等价！
        if criteria is None and isinstance(state, dict) and state.get("student_answer") == "36度":
            return {"ok": True, "type": "yes_no", "answer": True, "probability": 0.94}
        # 第 2 题错因归类 -> calculation
        if criteria and "calculation" in criteria:
            return {"ok": True, "type": "choice", "answer": "calculation", "confidence": 0.9}
        return None

    monkeypatch.setattr(exams_router, "run_structured_ai_task", _mock_exam_vision)
    monkeypatch.setattr(platform_client, "decide", _mock_decide)

    graded = client.post(
        "/api/exams/grade",
        json={
            "subject": "数学",
            "image_urls": ["/api/files/raw?p=page1.jpg", "/api/files/raw?p=page2.jpg"],
        },
    )
    assert graded.status_code == 201
    ex = graded.json()
    assert ex["total_questions"] == 2
    assert ex["correct_count"] == 1  # 第 1 题经决策模型复核翻盘为正确
    assert ex["total_score"] == 5
    assert ex["max_score"] == 15
    assert ex["items"][0]["status"] == "correct"
    assert ex["items"][0]["verified_by_decide"] is True
    assert ex["items"][1]["status"] == "wrong"
    assert ex["items"][1]["error_type"] == "calculation"

    # 批量将第 2 题收入错题本
    imp = client.post(f"/api/exams/{ex['id']}/import-mistakes", json={"q_nos": ["2"]})
    assert imp.status_code == 200
    assert imp.json()["imported_count"] == 1
    assert imp.json()["exam"]["items"][1]["saved_mistake_id"] is not None

    # 再次导入应幂等跳过
    imp2 = client.post(f"/api/exams/{ex['id']}/import-mistakes", json={"q_nos": ["2"]})
    assert imp2.status_code == 200
    assert imp2.json()["imported_count"] == 0
    assert imp2.json()["skipped_count"] == 1


def test_generate_mock_exam_by_semester_and_submit_online(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """验证按学期/知识点 AI 组卷（含理科交叉盲算）+ 在线交卷混合判分（0ms选择 + 150ms决策填空 + AI主观）。"""
    from app.routers import exams as exams_router

    client.post(
        "/api/profile",
        json={
            "nickname": "小雅",
            "stage": "high",
            "grade": 10,
            "region": "全国通用",
            "textbook_version": "人教版",
            "subjects": ["数学"],
        },
    )

    kn = client.get("/api/exams/knowledge-nodes?subject=数学")
    assert kn.status_code == 200
    assert isinstance(kn.json(), list)

    async def _mock_ai(_token: str, **kwargs):
        prompt = str(kwargs.get("prompt") or "")
        if "验算专家" in prompt:
            return {"correct_key": "B"}, "{}"
        if "单选题" in prompt:
            return (
                {
                    "questions": [
                        {
                            "question_type": "single_choice",
                            "stem": "函数 f(x)=x^2 在 [0,+∞) 上是（ ）",
                            "options": [
                                {"key": "A", "text": "减函数"},
                                {"key": "B", "text": "增函数"},
                                {"key": "C", "text": "奇函数"},
                                {"key": "D", "text": "常函数"},
                            ],
                            "standard_answer": "B",
                            "solution_md": "开口向上对称轴 x=0，右侧单调递增。",
                        }
                    ]
                },
                "{}",
            )
        if "填空题" in prompt:
            return (
                {
                    "questions": [
                        {
                            "question_type": "fill_blank",
                            "stem": "集合 {1,2} 的子集个数为 ____",
                            "standard_answer": "4",
                            "solution_md": "2^2 = 4。",
                        },
                        {
                            "question_type": "subjective",
                            "stem": "求 f(x)=x^2-2x+3 的最小值。",
                            "standard_answer": "2",
                            "solution_md": "配方得 (x-1)^2+2 >= 2。",
                        },
                    ]
                },
                "{}",
            )
        # 主观题批改
        return (
            {
                "status": "wrong",
                "score": 0,
                "error_type": "calculation",
                "comment": "配方常数项算错了。",
            },
            "{}",
        )

    async def _mock_decide(_token: str, *, state, question: str, criteria=None, timeout_sec: float = 4.0):
        if criteria is None and isinstance(state, dict) and state.get("student_answer") == "4个":
            return {"ok": True, "type": "yes_no", "answer": True, "probability": 0.92}
        return None

    monkeypatch.setattr(exams_router, "run_structured_ai_task", _mock_ai)
    monkeypatch.setattr(platform_client, "decide", _mock_decide)

    gen = client.post(
        "/api/exams/generate",
        json={
            "subject": "数学",
            "scope_mode": "semester",
            "semester": "first_term",
            "difficulty": "standard",
            "paper_size": "quiz_5",
        },
    )
    assert gen.status_code == 201
    paper = gen.json()
    assert "上学期" in paper["title"]
    assert paper["total_questions"] == 3
    assert paper["items"][0]["status"] == "unanswered"
    assert paper["items"][0]["verified_by_decide"] is True

    # 在线交卷：第 1 题选对 B，第 2 题填 "4个"（决策模型语义等价翻盘），第 3 题算错
    sub = client.post(
        f"/api/exams/{paper['id']}/submit",
        json={
            "answers": [
                {"q_no": "1", "answer_key": "B"},
                {"q_no": "2", "answer_text": "4个"},
                {"q_no": "3", "answer_text": "最小值是 1"},
            ]
        },
    )
    assert sub.status_code == 200
    graded = sub.json()
    assert graded["correct_count"] == 2
    assert graded["total_score"] == 10  # 5 + 5 + 0
    assert graded["items"][0]["status"] == "correct"
    assert graded["items"][1]["status"] == "correct"
    assert graded["items"][1]["verified_by_decide"] is True
    assert graded["items"][2]["status"] == "wrong"
    assert graded["items"][2]["error_type"] == "calculation"


def test_per_subject_editions_tongbian_lock_and_dynamic_kb_mount(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """验证分学科教材版本：三科强锁统编版、山东英语外研版/数学青岛版不串版本，并支持动态挂课标库。"""
    import httpx

    prof = client.patch(
        "/api/profile/me",
        json={
            "nickname": "齐鲁同学",
            "stage": "middle",
            "grade": 7,
            "region": "山东·青岛",
            "school_system": "6-3",
            "textbook_version": "青岛版",
            "subject_editions": {
                "语文": "试图覆盖语文",
                "历史": "试图覆盖历史",
                "数学": "青岛版",
                "英语": "外研版",
            },
            "subjects": ["语文", "数学", "英语", "历史"],
        },
    )
    assert prof.status_code == 200
    data = prof.json()
    assert data["subject_editions"]["语文"] == "统编版"
    assert data["subject_editions"]["历史"] == "统编版"
    assert data["subject_editions"]["数学"] == "青岛版"
    assert data["subject_editions"]["英语"] == "外研版"

    # Mock 热配置下发 edition_kb_map，校验建会话自动防串版本挂载对应学科库
    mounted_calls: list[list[str]] = []

    async def _fake_resolve_kb(stage: str, subject: str, edition: str) -> str | None:
        return {
            "middle:英语:外研版": "kb-en-fltrp-01",
            "middle:语文:统编版": "kb-zh-tongbian-01",
        }.get(f"{stage}:{subject}:{edition}")

    async def _fake_resolve_plugin(_token: str, _name: str) -> str | None:
        return "plugin-tutor"

    async def _fake_create_sess(_token: str, *, plugin_id: str | None, mounted_kb_ids: list[str]):
        mounted_calls.append(list(mounted_kb_ids))
        return httpx.Response(201, json={"id": f"sess-{len(mounted_calls)}"})

    captured_prompts: list[str] = []

    async def _fake_stream(_token: str, *, session_id: str, content: str, images=None, docs=None, audios=None):
        captured_prompts.append(content)
        yield b'event: delta\ndata: {"text":"ok"}\n\n'
        yield b"event: done\ndata: {}\n\n"

    monkeypatch.setattr(platform_client, "resolve_edition_kb_id", _fake_resolve_kb)
    monkeypatch.setattr(platform_client, "resolve_plugin_id", _fake_resolve_plugin)
    monkeypatch.setattr(platform_client, "create_chat_session", _fake_create_sess)
    monkeypatch.setattr(platform_client, "stream_chat_message", _fake_stream)

    s_en = client.post("/api/snap/sessions", json={"subject": "英语"})
    assert s_en.status_code == 201
    assert "kb-en-fltrp-01" in mounted_calls[-1]
    assert "kb-zh-tongbian-01" not in mounted_calls[-1]

    s_zh = client.post("/api/snap/sessions", json={"subject": "语文"})
    assert s_zh.status_code == 201
    assert "kb-zh-tongbian-01" in mounted_calls[-1]
    assert "kb-en-fltrp-01" not in mounted_calls[-1]

    r_en = client.post(
        "/api/snap/sessions/sess-1/explain",
        json={"subject": "英语", "mode": "hint_first", "prompt": "Module 3 vocabulary"},
    )
    assert r_en.status_code == 200
    assert "外研版" in captured_prompts[-1]

    r_zh = client.post(
        "/api/snap/sessions/sess-2/explain",
        json={"subject": "语文", "mode": "hint_first", "prompt": "背影赏析"},
    )
    assert r_zh.status_code == 200
    assert "统编版" in captured_prompts[-1]
