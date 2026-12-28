"""M2~M4 全闭环测试：错题本 + 举一反三验算 + 分题型判题 + 艾宾浩斯推进 + 学习计划。"""

from collections.abc import AsyncGenerator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.auth import CurrentUser, get_current_user
from app.core.config import settings
from app.core.db import get_session
from app.main import app
from app.models import Base
from app.models.tables import StudentProfile
from app.routers import mistakes as mistakes_router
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
        session.add(
            StudentProfile(
                platform_user_id="plat-e2e-user",
                nickname="小明",
                stage="middle",
                grade=8,
                region="全国通用",
                textbook_version="人教版",
                subjects_json=["数学", "物理"],
                personal_kb_id="kb-e2e-001",
            )
        )
        await session.commit()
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
            user_id="plat-e2e-user",
            email="e2e@example.com",
            role="user",
            access_token="mock-e2e-token",
        )

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        yield tc

    app.dependency_overrides.clear()


def test_full_learning_loop_m2_to_m4(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # Mock 知识库同步
    async def _mock_kb_sync(_token, _profile, mistake, _kname=""):
        from datetime import UTC, datetime

        mistake.kb_synced_at = datetime.now(UTC)
        return True

    monkeypatch.setattr(mistakes_router, "sync_mistake_to_personal_kb", _mock_kb_sync)

    # Mock AI 结构化出题与批改
    async def _mock_ai_drill(_token, *, prompt: str, **_kwargs):
        if "验算专家" in prompt:
            return {"correct_key": "B", "check_note": "独立验算 180 - 96 = 84"}, ""
        if "变式练习题" in prompt:
            return {
                "questions": [
                    {
                        "question_type": "single_choice",
                        "stem_md": "若 $\\angle C = 32^\\circ$，求 $\\angle DAC$。",
                        "options": [
                            {"key": "A", "text": "64°"},
                            {"key": "B", "text": "84°"},
                            {"key": "C", "text": "116°"},
                        ],
                        "answer": {"correct_key": "B", "reference": "84°"},
                        "solution_md": "$\\angle DAC = 180^\\circ - 3\\times 32^\\circ = 84^\\circ$",
                    },
                    {
                        "question_type": "subjective",
                        "stem_md": "用配方法求 $y = -x^2 + 4x - 1$ 最大值。",
                        "options": None,
                        "answer": {"reference": "最大值为 3"},
                        "solution_md": "$y = -(x-2)^2 + 3$，最大值为 3。",
                    },
                ]
            }, ""
        return {
            "is_correct": True,
            "score": 95,
            "error_step": "",
            "error_type": None,
            "feedback_md": "配方步骤完全正确，符号处理非常稳！",
        }, ""

    monkeypatch.setattr(practice_router, "run_structured_ai_task", _mock_ai_drill)

    async def _mock_ai_plan(_token, *, prompt: str, **_kwargs):
        return {
            "title": "数学 · 3 天二次函数突破计划",
            "tasks": [
                {"day_index": 1, "task_type": "concept", "title": "梳理配方法提负号口诀"},
                {"day_index": 2, "task_type": "drill", "title": "完成 2 道二次函数变式题"},
                {"day_index": 3, "task_type": "review", "title": "复盘全部错题避坑卡"},
            ],
        }, ""

    monkeypatch.setattr(plans_router, "run_structured_ai_task", _mock_ai_plan)

    # 1. 创建错题（M2）
    m_resp = client.post(
        "/api/mistakes",
        json={
            "subject": "数学",
            "sub_topic": "二次函数配方法",
            "stem_md": "求 $y = -2x^2 + 8x - 3$ 的最大值。",
            "analysis_md": "$y = -2(x-2)^2 + 5$，最大值为 5。",
            "summary_tip": "提负号时括号内必须变号。",
            "error_type": "calculation",
        },
    )
    assert m_resp.status_code == 201
    mistake = m_resp.json()
    assert mistake["kb_synced"] is True
    assert mistake["review_stage"] == 0

    # 2. 基于错题发起举一反三刻意练习（M3）
    p_resp = client.post(
        "/api/practice/sessions",
        json={
            "mode": "variant",
            "mistake_id": mistake["id"],
            "variant_type": "same_pattern",
            "count": 2,
        },
    )
    assert p_resp.status_code == 201
    ps = p_resp.json()
    assert ps["total_count"] == 2

    # 3. 客观题本地秒判（且客观题通过独立盲做验算）
    q1 = next(x for x in ps["items"] if x["question_type"] == "single_choice")
    assert q1["verified"] is True
    g1 = client.post(
        f"/api/practice/sessions/{ps['id']}/items/{q1['id']}/grade",
        json={"answer_key": "B"},
    )
    assert g1.status_code == 200
    assert g1.json()["is_correct"] is True
    assert g1.json()["score"] == 100

    # 4. 主观题 AI 按步批改
    q2 = next(x for x in ps["items"] if x["question_type"] == "subjective")
    g2 = client.post(
        f"/api/practice/sessions/{ps['id']}/items/{q2['id']}/grade",
        json={"answer_text": "y = -(x-2)^2 + 3，所以最大值为 3"},
    )
    assert g2.status_code == 200
    assert g2.json()["is_correct"] is True
    assert g2.json()["score"] == 95

    # 5. 完成结算 → 艾宾浩斯阶段从 0 进阶到 1
    comp = client.post(f"/api/practice/sessions/{ps['id']}/complete")
    assert comp.status_code == 200
    comp_data = comp.json()
    assert comp_data["accuracy"] == 100
    assert comp_data["mistake_updates"][0]["passed"] is True
    assert comp_data["mistake_updates"][0]["new_stage"] == 1

    # 6. 薄弱点诊断 + 学习计划生成 + 勾选今日任务 + 今日工作台联动（M4）
    weak = client.get("/api/plans/weak-points").json()
    assert len(weak) >= 1

    plan_resp = client.post(
        "/api/plans/generate",
        json={"subject": "数学", "goal": "攻克二次函数", "days": 3},
    )
    assert plan_resp.status_code == 201
    plan = plan_resp.json()
    assert len(plan["tasks"]) == 3

    first_task_id = plan["tasks"][0]["id"]
    tick = client.patch(f"/api/plans/tasks/{first_task_id}", json={"status": "done"})
    assert tick.status_code == 200
    assert tick.json()["status"] == "done"

    dash = client.get("/api/dashboard/today").json()
    assert dash["today_tasks_total"] == 1
    assert dash["today_tasks_done"] == 1
