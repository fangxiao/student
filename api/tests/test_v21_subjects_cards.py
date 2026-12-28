"""V2.1 分科能力底座、分科讲题路由与统一记忆卡（预置包/AI制卡/艾宾浩斯复习）测试。"""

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
from app.models.tables import StudentProfile
from app.routers import cards as cards_router
from app.routers.snap import ExplainPayload, _build_socratic_prompt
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
            user_id="plat-v21-user",
            email="v21@example.com",
            role="user",
            access_token="mock-token",
        )

    async def _mock_create_kb(_token: str, _name: str) -> str:
        return "kb-v21-001"

    monkeypatch.setattr(platform_client, "create_personal_kb", _mock_create_kb)
    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        tc.post(
            "/api/profile",
            json={
                "nickname": "小雨",
                "stage": "middle",
                "grade": 8,
                "region": "全国通用",
                "textbook_version": "人教版",
                "subjects": ["数学", "语文", "英语", "历史"],
            },
        )
        yield tc

    app.dependency_overrides.clear()


def test_snap_prompt_subject_routing() -> None:
    profile = StudentProfile(
        platform_user_id="u1",
        nickname="小雨",
        stage="middle",
        grade=8,
        region="全国通用",
        textbook_version="人教版",
        subjects_json=["数学", "英语", "语文", "历史"],
    )
    en_prompt = _build_socratic_prompt(
        profile, ExplainPayload(subject="英语", mode="hint_first", prompt="He ____ to school.")
    )
    zh_prompt = _build_socratic_prompt(
        profile, ExplainPayload(subject="语文", mode="hint_first", prompt="赏析画线句子的表达效果")
    )
    hist_prompt = _build_socratic_prompt(
        profile, ExplainPayload(subject="历史", mode="hint_first", prompt="简述商鞅变法的影响")
    )
    math_prompt = _build_socratic_prompt(
        profile, ExplainPayload(subject="数学", mode="hint_first", prompt="解方程 x^2-4=0")
    )

    assert "英语启发式引导模式" in en_prompt
    assert "语文启发式引导模式" in zh_prompt
    assert "概念与采分点启发模式" in hist_prompt
    assert "几何/函数/物理受力" in math_prompt


def test_subject_capabilities_and_preset_import_and_review(client: TestClient) -> None:
    cap_resp = client.get("/api/subjects/capabilities")
    assert cap_resp.status_code == 200
    caps = cap_resp.json()
    subjects = [c["subject"] for c in caps]
    assert subjects == ["数学", "语文", "英语", "历史"]
    en_cap = next(c for c in caps if c["subject"] == "英语")
    assert any(t["id"] == "vocab" for t in en_cap["tools"])
    assert any(t["id"] == "shadowing" for t in en_cap["tools"])

    # 1. 查询预置包并一键导入英语词库（二次导入自动去重）
    presets = client.get("/api/cards/presets", params={"stage": "middle"}).json()
    assert len(presets) >= 3
    pack_id = "en-middle-core-1"
    imp1 = client.post(f"/api/cards/presets/{pack_id}/import")
    assert imp1.status_code == 201
    assert imp1.json()["imported_count"] == 10
    assert imp1.json()["skipped_count"] == 0

    imp2 = client.post(f"/api/cards/presets/{pack_id}/import")
    assert imp2.status_code == 201
    assert imp2.json()["imported_count"] == 0
    assert imp2.json()["skipped_count"] == 10

    # 2. 今日工作台聚合返回到期记忆卡计数
    dash = client.get("/api/dashboard/today").json()
    assert dash["total_cards_count"] == 10
    assert dash["due_cards_count"] == 10
    assert len(dash["subject_capabilities"]) == 4

    # 3. 拼写核对复习推进艾宾浩斯进度
    cards = client.get("/api/cards", params={"subject": "英语", "card_type": "vocab"}).json()
    target = next(c for c in cards if c["front_md"] == "environment")
    rev_ok = client.post(
        f"/api/cards/{target['id']}/review", json={"typed_answer": "Environment"}
    )
    assert rev_ok.status_code == 200
    assert rev_ok.json()["passed"] is True
    assert rev_ok.json()["card"]["review_stage"] == 1
    assert rev_ok.json()["card"]["is_due"] is False

    # 4. 模糊与忘记处理
    target2 = next(c for c in cards if c["front_md"] == "encourage")
    rev_fuzzy = client.post(f"/api/cards/{target2['id']}/review", json={"result": "fuzzy"})
    assert rev_fuzzy.status_code == 200
    assert rev_fuzzy.json()["passed"] is False
    assert rev_fuzzy.json()["card"]["review_stage"] == 0

    # 5. 删除卡片
    del_resp = client.delete(f"/api/cards/{target2['id']}")
    assert del_resp.status_code == 204


def test_import_cards_from_media_ai_and_fallback(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _mock_ai_ok(*_args, **_kwargs):
        return (
            {
                "unit_tag": "人教八上 Unit 2",
                "cards": [
                    {
                        "front_md": "habit",
                        "back_md": "n. 习惯",
                        "payload": {"word": "habit", "meaning_zh": "习惯"},
                    }
                ],
            },
            "{}",
        )

    monkeypatch.setattr(cards_router, "run_structured_ai_task", _mock_ai_ok)
    resp = client.post(
        "/api/cards/import-from-media",
        json={
            "subject": "英语",
            "card_type": "vocab",
            "source_text": "habit - 习惯",
        },
    )
    assert resp.status_code == 201
    assert resp.json()["imported_count"] == 1
    assert resp.json()["cards"][0]["unit_tag"] == "人教八上 Unit 2"

    # AI 返回空时自动走多行文本兜底
    async def _mock_ai_empty(*_args, **_kwargs):
        return None, ""

    monkeypatch.setattr(cards_router, "run_structured_ai_task", _mock_ai_empty)
    resp2 = client.post(
        "/api/cards/import-from-media",
        json={
            "subject": "语文",
            "card_type": "dictation",
            "source_text": "yùn niàng - 酝酿\njìng mì - 静谧",
        },
    )
    assert resp2.status_code == 201
    assert resp2.json()["imported_count"] == 2
