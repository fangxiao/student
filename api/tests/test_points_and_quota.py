"""墨枢统一积分账本、防重幂等、批量兑换单价与 AI 失败退分回归测试。"""

from collections.abc import AsyncGenerator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.auth import CurrentUser, get_current_user
from app.core.config import settings
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.main import app
from app.models import Base
from app.services.quota import (
    check_and_consume_quota,
    current_points_balance,
    current_points_charge_ctx,
    current_points_charged,
    earn_task_points,
    get_points_cost_for_action,
    refund_current_points_if_charged,
)


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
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
            user_id="plat-pts-001",
            email="pts@example.com",
            role="user",
            access_token="mock-token",
        )

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        yield tc

    app.dependency_overrides.clear()


def test_arcade_reward_scoring_and_idempotency(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[dict] = []

    async def _mock_points(method: str, path: str, token: str, *, end_user_id: str, json_body=None):
        calls.append({"method": method, "path": path, "end_user_id": end_user_id, "body": json_body})
        return httpx.Response(200, json={"balance": 2040, "idempotent": len(calls) > 1})

    monkeypatch.setattr(platform_client, "points_request", _mock_points)

    # 3 星且未看解法提示 = 30 + 10 = 40 分
    r1 = client.post(
        "/api/arcade/reward",
        json={"run_id": "run-abc-123", "game": "meteor_defense" if False else "math_tower", "grade": 4, "level": 3, "stars": 3, "used_hint": False},
    )
    assert r1.status_code == 200
    assert r1.json()["amount"] == 40
    assert calls[0]["body"]["event_type"] == "arcade_clear"
    assert calls[0]["body"]["idempotency_key"] == "arcade:run-abc-123"

    # 2 星且看了提示 = 20 分
    r2 = client.post(
        "/api/arcade/reward",
        json={"run_id": "run-def-456", "game": "hanzi_builder", "grade": 3, "level": 5, "stars": 2, "used_hint": True},
    )
    assert r2.status_code == 200
    assert r2.json()["amount"] == 20


def test_redeem_quota_passes_unit_cost_not_squared(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """回归：批量兑换 quantity=2 时必须向平台传单价 cost=50（而非 100，避免平方级多扣分）。"""
    calls: list[dict] = []

    async def _mock_points(method: str, path: str, token: str, *, end_user_id: str, json_body=None):
        calls.append({"method": method, "path": path, "body": json_body})
        return httpx.Response(200, json={"balance": 1900, "idempotent": False})

    monkeypatch.setattr(platform_client, "points_request", _mock_points)

    r = client.post(
        "/api/profile/redeem-quota",
        json={"quantity": 2, "idempotency_key": "idem-q2"},
    )
    assert r.status_code == 200
    assert calls[0]["path"] == "/api/points/redeem"
    assert calls[0]["body"]["cost"] == 50  # 单价 50！
    assert calls[0]["body"]["quantity"] == 2
    assert r.json()["cost"] == 100  # 返回给前端的总价 100
    assert r.json()["redeemed"] == 2


def test_redeem_quota_idempotent_replay_does_not_double_grant(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _mock_points(method: str, path: str, token: str, *, end_user_id: str, json_body=None):
        return httpx.Response(200, json={"balance": 1950, "idempotent": True})

    monkeypatch.setattr(platform_client, "points_request", _mock_points)

    r = client.post(
        "/api/profile/redeem-quota",
        json={"quantity": 1, "idempotency_key": "idem-replay"},
    )
    assert r.status_code == 200
    assert r.json()["idempotent"] is True
    assert r.json()["redeemed"] == 0
    assert r.json()["cost"] == 0
    assert r.json()["quota"]["daily_ai_limit"] == settings.default_daily_ai_limit


async def test_ai_charge_and_refund_on_failure(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[dict] = []

    async def _mock_points(method: str, path: str, token: str, *, end_user_id: str, json_body=None):
        calls.append({"path": path, "body": json_body})
        return httpx.Response(200, json={"balance": 1970})

    monkeypatch.setattr(platform_client, "points_request", _mock_points)
    t_c = current_points_charged.set(0)
    t_b = current_points_balance.set(None)
    t_ctx = current_points_charge_ctx.set(None)
    try:
        assert get_points_cost_for_action("generate_exam") == 30
        assert get_points_cost_for_action("essay_grade_语文") == 20
        assert get_points_cost_for_action("snap_hint_first") == 10

        await check_and_consume_quota(
            db_session,
            "plat-refund-001",
            action="generate_exam",
            access_token="tok-123",
        )
        assert current_points_charged.get() == 30
        assert current_points_balance.get() == 1970
        assert calls[0]["path"] == "/api/points/redeem"
        orig_key = calls[0]["body"]["idempotency_key"]

        # 模拟后续 AI 失败触发退分
        refunded = await refund_current_points_if_charged(reason="http_502")
        assert refunded is True
        assert current_points_charged.get() == 0
        assert calls[1]["path"] == "/api/points/earn"
        assert calls[1]["body"]["event_type"] == "ai_refund"
        assert calls[1]["body"]["amount"] == 30
        assert calls[1]["body"]["idempotency_key"] == f"refund:{orig_key}"

        # 二次调用退分必须幂等跳过
        assert await refund_current_points_if_charged(reason="duplicate") is False
    finally:
        current_points_charged.reset(t_c)
        current_points_balance.reset(t_b)
        current_points_charge_ctx.reset(t_ctx)


async def test_earn_task_points_sends_expected_payload(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: list[dict] = []

    async def _mock_points(method: str, path: str, token: str, *, end_user_id: str, json_body=None):
        captured.append({"path": path, "end_user_id": end_user_id, "body": json_body})
        return httpx.Response(200, json={"balance": 2010})

    monkeypatch.setattr(platform_client, "points_request", _mock_points)

    ok = await earn_task_points(
        access_token="tok-task",
        platform_user_id="user-task-1",
        event_type="card_review",
        amount=10,
        idempotency_key="card_review:c1:2027-01-01",
        meta={"card_id": "c1"},
    )
    assert ok is True
    assert captured[0]["path"] == "/api/points/earn"
    assert captured[0]["body"]["event_type"] == "card_review"
    assert captured[0]["body"]["amount"] == 10
    assert captured[0]["body"]["idempotency_key"] == "card_review:c1:2027-01-01"
