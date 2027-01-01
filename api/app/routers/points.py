"""墨枢统一积分账本对接路由（零重复本地积分表）。

包含：
- GET  /api/points/balance        查询当前用户积分余额与今日赚取/兑换限额
- GET  /api/points/ledger         查询当前用户积分流水
- POST /api/arcade/reward         闯关结算发积分（服务端计算奖励 + 幂等防刷）
- POST /api/profile/redeem-quota  扣除 50 积分兑换今日 +1 次 AI 额度（原子扣减后再加额）
"""

import uuid
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.schemas.student import QuotaOut
from app.services.quota import get_or_create_quota

router = APIRouter(tags=["points"])

REDEEM_COST_PER_QUOTA = 50


class ArcadeRewardPayload(BaseModel):
    run_id: str = Field(..., min_length=4, max_length=80)
    game: Literal[
        "math_tower",
        "hanzi_builder",
        "word_builder",
        "circuit_keeper",
        "atom_balancer",
        "gene_garden",
        "history_order",
        "climate_detective",
        "law_court",
    ] = "math_tower"
    grade: int = Field(default=3, ge=1, le=6)
    level: int = Field(default=3, ge=1, le=10)
    stars: int = Field(default=1, ge=1, le=3)
    used_hint: bool = False


class RedeemQuotaPayload(BaseModel):
    quantity: int = Field(default=1, ge=1, le=3)
    idempotency_key: str | None = Field(default=None, max_length=100)
    source: str = Field(default="arcade_result", max_length=64)


class RedeemQuotaOut(BaseModel):
    redeemed: int
    cost: int
    idempotent: bool
    balance: int | None = None
    quota: QuotaOut


def _extract_upstream_error(resp: httpx.Response, fallback_code: str, fallback_msg: str) -> tuple[str, str]:
    try:
        body = resp.json()
        if isinstance(body, dict):
            err = body.get("error")
            if isinstance(err, dict):
                return (
                    str(err.get("code") or fallback_code),
                    str(err.get("message") or fallback_msg),
                )
            if body.get("detail"):
                detail = body["detail"]
                if isinstance(detail, dict):
                    return (
                        str(detail.get("code") or fallback_code),
                        str(detail.get("message") or fallback_msg),
                    )
                return fallback_code, str(detail)
    except Exception:
        pass
    return fallback_code, fallback_msg


@router.get("/points/balance")
async def get_points_balance(
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    try:
        resp = await platform_client.points_request(
            "GET",
            "/api/points/balance",
            user.access_token,
            end_user_id=user.user_id,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "points_unavailable", "message": f"积分服务暂不可用：{exc}"},
        ) from exc

    if resp.status_code >= 400:
        code, msg = _extract_upstream_error(resp, "points_error", "获取积分余额失败")
        raise HTTPException(status_code=resp.status_code, detail={"code": code, "message": msg})
    return resp.json()


@router.post("/points/daily-checkin")
async def claim_daily_checkin(
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """每日登录签到领取 +100 积分（全生态每天限领 1 次，幂等防重）。"""
    try:
        resp = await platform_client.points_request(
            "POST",
            "/api/points/daily-checkin",
            user.access_token,
            end_user_id=user.user_id,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "points_unavailable", "message": f"积分服务暂不可用：{exc}"},
        ) from exc

    if resp.status_code >= 400:
        code, msg = _extract_upstream_error(resp, "checkin_failed", "每日签到失败")
        raise HTTPException(status_code=resp.status_code, detail={"code": code, "message": msg})
    return resp.json()


@router.get("/points/tasks")
async def get_points_tasks(
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> list | dict:
    """拉取当前应用的赚积分任务面板（由墨枢 app_configs.points_tasks 热配置驱动）。"""
    try:
        resp = await platform_client.points_request(
            "GET",
            "/api/points/tasks",
            user.access_token,
            end_user_id=user.user_id,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "points_unavailable", "message": f"任务服务暂不可用：{exc}"},
        ) from exc

    if resp.status_code >= 400:
        code, msg = _extract_upstream_error(resp, "points_tasks_error", "获取赚积分任务失败")
        raise HTTPException(status_code=resp.status_code, detail={"code": code, "message": msg})
    return resp.json()


@router.get("/points/ledger")
async def get_points_ledger(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    limit: int = Query(default=20, ge=1, le=100),
    app_only: bool = Query(default=True),
) -> list | dict:
    qs = f"?limit={limit}&app_only={'true' if app_only else 'false'}"
    try:
        resp = await platform_client.points_request(
            "GET",
            f"/api/points/ledger{qs}",
            user.access_token,
            end_user_id=user.user_id,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "points_unavailable", "message": f"积分服务暂不可用：{exc}"},
        ) from exc

    if resp.status_code >= 400:
        code, msg = _extract_upstream_error(resp, "points_error", "获取积分流水失败")
        raise HTTPException(status_code=resp.status_code, detail={"code": code, "message": msg})
    return resp.json()


@router.post("/arcade/reward")
async def claim_arcade_reward(
    payload: ArcadeRewardPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    """闯关通关后发放积分：服务端权威计分（防前端篡改），经平台 idempotency_key 防重领。"""
    # 1 星 10 分 / 2 星 20 分 / 3 星 30 分；未使用「看解法」额外 +10 鼓励独立思考
    base_amount = payload.stars * 10
    bonus = 10 if not payload.used_hint else 0
    amount = min(40, base_amount + bonus)

    try:
        resp = await platform_client.points_request(
            "POST",
            "/api/points/earn",
            user.access_token,
            end_user_id=user.user_id,
            json_body={
                "event_type": "arcade_clear",
                "amount": amount,
                "idempotency_key": f"arcade:{payload.run_id}",
                "meta": {
                    "game": payload.game,
                    "grade": payload.grade,
                    "level": payload.level,
                    "stars": payload.stars,
                    "used_hint": payload.used_hint,
                },
            },
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "points_unavailable", "message": f"积分服务暂不可用：{exc}"},
        ) from exc

    if resp.status_code >= 400:
        code, msg = _extract_upstream_error(resp, "points_earn_failed", "积分发放失败")
        raise HTTPException(status_code=resp.status_code, detail={"code": code, "message": msg})

    data = resp.json() if resp.content else {}
    return {"amount": amount, **(data if isinstance(data, dict) else {})}


@router.post("/profile/redeem-quota", response_model=RedeemQuotaOut)
async def redeem_extra_ai_quota(
    payload: RedeemQuotaPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> RedeemQuotaOut:
    """使用墨枢积分兑换今日额外 AI 额度：先原子扣分成功且非幂等重放，再增加今日额度。"""
    total_cost = REDEEM_COST_PER_QUOTA * payload.quantity
    idem_key = (payload.idempotency_key or "").strip() or f"redeem:{user.user_id}:{uuid.uuid4().hex}"

    try:
        resp = await platform_client.points_request(
            "POST",
            "/api/points/redeem",
            user.access_token,
            end_user_id=user.user_id,
            json_body={
                "reward_type": "extra_ai_quota",
                "cost": REDEEM_COST_PER_QUOTA,
                "quantity": payload.quantity,
                "idempotency_key": idem_key,
                "meta": {"source": payload.source},
            },
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "points_unavailable", "message": f"积分服务暂不可用：{exc}"},
        ) from exc

    if resp.status_code >= 400:
        code, msg = _extract_upstream_error(resp, "points_redeem_failed", "积分兑换失败")
        raise HTTPException(status_code=resp.status_code, detail={"code": code, "message": msg})

    body = resp.json() if resp.content else {}
    is_idempotent = bool(body.get("idempotent", False)) if isinstance(body, dict) else False
    balance = body.get("balance") if isinstance(body, dict) else None

    quota = await get_or_create_quota(session, user.user_id)
    if not is_idempotent:
        quota.daily_ai_limit += payload.quantity
    await session.commit()
    await session.refresh(quota)

    return RedeemQuotaOut(
        redeemed=0 if is_idempotent else payload.quantity,
        cost=0 if is_idempotent else total_cost,
        idempotent=is_idempotent,
        balance=int(balance) if isinstance(balance, (int, float)) else None,
        quota=QuotaOut(
            daily_ai_limit=quota.daily_ai_limit,
            daily_ai_used=quota.daily_ai_used,
            remaining=max(0, quota.daily_ai_limit - quota.daily_ai_used),
            reset_date=quota.reset_date,
            tier=quota.tier,
        ),
    )
