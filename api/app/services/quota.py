"""每日 AI 额度检查与审计留痕服务（阶段 1 防刷保护，阶段 2 平滑接付费权益）。"""

from datetime import date

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.tables import UsageLog, UserQuota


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


async def check_and_consume_quota(
    session: AsyncSession,
    platform_user_id: str,
    *,
    action: str,
    student_profile_id: str | None = None,
    model_name: str = "auto",
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
    latency_ms: int = 0,
) -> UserQuota:
    quota = await get_or_create_quota(session, platform_user_id)
    if quota.daily_ai_used >= quota.daily_ai_limit:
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
