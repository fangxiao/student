"""M0 核心后端单元测试（认证复用、学生档案、限额保护、知识点树、今日工作台）。"""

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
from app.services.quota import check_and_consume_quota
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
            user_id="plat-user-001",
            email="student@example.com",
            role="user",
            access_token="mock-token",
        )

    async def _mock_create_kb(_token: str, _name: str) -> str:
        return "kb-mock-001"

    monkeypatch.setattr(platform_client, "create_personal_kb", _mock_create_kb)
    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        yield tc

    app.dependency_overrides.clear()


def test_health(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_knowledge_nodes_seeded_and_filtered(client: TestClient) -> None:
    resp = client.get("/api/knowledge-nodes", params={"stage": "middle", "subject": "数学"})
    assert resp.status_code == 200
    nodes = resp.json()
    assert len(nodes) >= 5
    assert all(n["stage"] == "middle" and n["subject"] == "数学" for n in nodes)


def test_profile_lifecycle_and_today_dashboard(client: TestClient) -> None:
    assert client.get("/api/profile/me").json() is None

    create_resp = client.post(
        "/api/profile",
        json={
            "nickname": "小明",
            "stage": "middle",
            "grade": 8,
            "region": "全国通用",
            "textbook_version": "人教版",
            "subjects": ["数学", "物理", "英语"],
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["nickname"] == "小明"
    assert created["personal_kb_id"] == "kb-mock-001"

    patch_resp = client.patch("/api/profile/me", json={"grade": 9})
    assert patch_resp.status_code == 200
    assert patch_resp.json()["grade"] == 9

    dash_resp = client.get("/api/dashboard/today")
    assert dash_resp.status_code == 200
    dash = dash_resp.json()
    assert dash["profile"]["grade"] == 9
    assert dash["quota"]["daily_ai_limit"] == settings.default_daily_ai_limit
    assert dash["quota"]["remaining"] == settings.default_daily_ai_limit


async def test_daily_quota_limit_enforced(db_session: AsyncSession) -> None:
    for _ in range(settings.default_daily_ai_limit):
        await check_and_consume_quota(db_session, "plat-user-limit", action="snap_explain")
    await db_session.commit()

    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc_info:
        await check_and_consume_quota(db_session, "plat-user-limit", action="snap_explain")
    assert exc_info.value.status_code == 429
    assert exc_info.value.detail["code"] == "daily_quota_exceeded"
