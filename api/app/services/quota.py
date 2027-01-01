"""每日 AI 额度检查、墨枢统一积分扣费与审计留痕服务。"""

import contextvars
import logging
import uuid
from datetime import date

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.platform_client import platform_client
from app.models.tables import UsageLog, UserQuota

logger = logging.getLogger(__name__)

current_points_charged: contextvars.ContextVar[int] = contextvars.ContextVar(
    "current_points_charged", default=0
)
current_points_balance: contextvars.ContextVar[int | None] = contextvars.ContextVar(
    "current_points_balance", default=None
)
current_points_charge_ctx: contextvars.ContextVar[dict | None] = contextvars.ContextVar(
    "current_points_charge_ctx", default=None
)

# 按 AI 能力档位锚定的积分单价（与平台讨论口径一致）
def get_points_cost_for_action(action: str) -> int:
    if action in ("generate_exam", "grade_exam"):
        return 30
    if action == "grade_exam_submit" or action.startswith("essay_grade"):
        return 20
    return 10


async def get_or_create_quota(session: AsyncSession, platform_user_id: str) -> UserQuota:
    today = date.today()
    stmt = select(UserQuota).where(UserQuota.platform_user_id == platform_user_id)
    quota = (await session.execute(stmt)).scalar_one_or_none()
    if quota is None:
        quota = UserQuota(
            platform_user_id=platform_user_id,
            daily_ai_limit=settings.default_daily_ai_limit,
            daily_ai_used=0,
            reset_date=today,
            tier="beta_free",
        )
        session.add(quota)
        await session.flush()
    elif quota.reset_date < today:
        quota.daily_ai_used = 0
        quota.daily_ai_limit = settings.default_daily_ai_limit
        quota.reset_date = today
        await session.flush()
    return quota


async def _deduct_platform_points(
    *,
    access_token: str,
    platform_user_id: str,
    action: str,
    cost: int,
) -> None:
    """调用墨枢统一积分账本扣除对应积分；余额不足时抛出友好 400 提示。"""
    idem_key = f"ai:{action}:{platform_user_id}:{uuid.uuid4().hex}"
    try:
        resp = await platform_client.points_request(
            "POST",
            "/api/points/redeem",
            access_token,
            end_user_id=platform_user_id,
            json_body={
                "reward_type": f"ai_{action}",
                "cost": cost,
                "quantity": 1,
                "idempotency_key": idem_key,
                "meta": {"action": action, "cost": cost},
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Points deduct unavailable for action=%s: %s", action, exc)
        return

    if resp.status_code == 200:
        current_points_charged.set(cost)
        current_points_charge_ctx.set(
            {
                "access_token": access_token,
                "platform_user_id": platform_user_id,
                "action": action,
                "cost": cost,
                "idem_key": idem_key,
            }
        )
        try:
            body = resp.json()
            if isinstance(body, dict) and isinstance(body.get("balance"), (int, float)):
                current_points_balance.set(int(body["balance"]))
        except Exception:
            pass
    elif resp.status_code == 400:
        code = "points_error"
        try:
            body = resp.json()
            err = body.get("error") if isinstance(body, dict) else None
            if isinstance(err, dict):
                code = str(err.get("code") or code)
        except Exception:
            pass
        if code == "points_insufficient":
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "points_insufficient",
                    "message": f"积分不够啦（本次需要 {cost} 分）！每日签到可领 100 分，或去「趣味游乐场」闯关赚积分～",
                },
            )
    elif resp.status_code == 429:
        # 平台默认 today_redeem_limit=3 可能尚未调高；仅记日志放行，避免误拦正常学习
        logger.warning(
            "Points redeem hit daily limit (429) for user=%s action=%s; skipping hard block.",
            platform_user_id,
            action,
        )
    elif resp.status_code >= 400:
        logger.warning(
            "Points deduct returned %s for action=%s: %s",
            resp.status_code,
            action,
            resp.text[:200],
        )


async def refund_current_points_if_charged(reason: str = "ai_failed") -> bool:
    """当本次请求已扣积分但后续 AI 调用失败（异常或 5xx）时，幂等退还积分。"""
    ctx = current_points_charge_ctx.get()
    if not ctx:
        return False
    current_points_charge_ctx.set(None)
    current_points_charged.set(0)
    try:
        resp = await platform_client.points_request(
            "POST",
            "/api/points/earn",
            ctx["access_token"],
            end_user_id=ctx["platform_user_id"],
            json_body={
                "event_type": "ai_refund",
                "amount": ctx["cost"],
                "idempotency_key": f"refund:{ctx['idem_key']}",
                "meta": {"action": ctx["action"], "reason": reason},
            },
        )
        if resp.status_code == 200:
            logger.info(
                "Refunded %d points for user=%s action=%s reason=%s",
                ctx["cost"],
                ctx["platform_user_id"],
                ctx["action"],
                reason,
            )
            return True
        logger.warning("Points refund failed (%s): %s", resp.status_code, resp.text[:200])
    except Exception as exc:
        logger.warning("Points refund error for action=%s: %s", ctx["action"], exc)
    return False


async def earn_task_points(
    *,
    access_token: str | None,
    platform_user_id: str,
    event_type: str,
    amount: int,
    idempotency_key: str,
    meta: dict | None = None,
) -> bool:
    """上报任务完成奖励（best-effort + 幂等防重；达上限或网络异常不阻断主流程）。"""
    if not access_token or amount <= 0:
        return False
    try:
        resp = await platform_client.points_request(
            "POST",
            "/api/points/earn",
            access_token,
            end_user_id=platform_user_id,
            json_body={
                "event_type": event_type,
                "amount": amount,
                "idempotency_key": idempotency_key,
                "meta": meta or {},
            },
        )
        return resp.status_code == 200
    except Exception as exc:
        logger.warning("Points task earn skipped for event=%s: %s", event_type, exc)
        return False


async def check_and_consume_quota(
    session: AsyncSession,
    platform_user_id: str,
    *,
    action: str,
    student_profile_id: str | None = None,
    access_token: str | None = None,
    model_name: str = "auto",
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
    latency_ms: int = 0,
) -> UserQuota:
    quota = await get_or_create_quota(session, platform_user_id)

    # 优先通过墨枢统一积分账本扣费；未传 access_token 时（如本地单测）保留每日限额兜底
    if access_token:
        cost = get_points_cost_for_action(action)
        await _deduct_platform_points(
            access_token=access_token,
            platform_user_id=platform_user_id,
            action=action,
            cost=cost,
        )
    elif quota.daily_ai_used >= quota.daily_ai_limit:
        raise HTTPException(
            status_code=429,
            detail={
                "code": "daily_quota_exceeded",
                "message": "今日 AI 讲解额度已用完（明天 0 点自动恢复），你仍可查看错题本和继续做客观练习。",
            },
        )

    quota.daily_ai_used += 1
    session.add(
        UsageLog(
            platform_user_id=platform_user_id,
            student_profile_id=student_profile_id,
            action=action,
            model_name=model_name,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            latency_ms=latency_ms,
        )
    )
    await session.flush()
    return quota
