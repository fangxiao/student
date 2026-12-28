"""复用 agentplatform 账号体系的鉴权依赖（带短 TTL 缓存）。"""

import time
from dataclasses import dataclass
from typing import Annotated

from fastapi import Header, HTTPException

from app.core.config import settings
from app.core.platform_client import current_end_user_id, platform_client


@dataclass
class CurrentUser:
    user_id: str
    email: str
    role: str
    access_token: str


_auth_cache: dict[str, tuple[float, CurrentUser]] = {}


def clear_auth_cache(token: str | None = None) -> None:
    if token:
        _auth_cache.pop(token, None)
    else:
        _auth_cache.clear()


def prime_auth_cache(token: str, user_data: dict) -> None:
    """登录成功后直接预热鉴权缓存，避免跳转首页时再次跨公网回源 /auth/me。"""
    if not token or not user_data or not user_data.get("id"):
        return
    user = CurrentUser(
        user_id=str(user_data["id"]),
        email=str(user_data.get("email", "")),
        role=str(user_data.get("role", "user")),
        access_token=token,
    )
    _auth_cache[token] = (time.monotonic() + settings.auth_cache_ttl_seconds, user)


async def get_current_user(
    authorization: Annotated[str | None, Header()] = None,
) -> CurrentUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=401,
            detail={"code": "unauthorized", "message": "请先登录学生工作台"},
        )
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=401,
            detail={"code": "unauthorized", "message": "无效的认证令牌"},
        )

    now = time.monotonic()
    cached = _auth_cache.get(token)
    if cached and cached[0] > now:
        current_end_user_id.set(cached[1].user_id)
        return cached[1]

    me = await platform_client.get_me(token)
    if not me or not me.get("id"):
        _auth_cache.pop(token, None)
        raise HTTPException(
            status_code=401,
            detail={"code": "token_invalid", "message": "登录已过期，请重新登录"},
        )

    user = CurrentUser(
        user_id=str(me["id"]),
        email=str(me.get("email", "")),
        role=str(me.get("role", "user")),
        access_token=token,
    )
    _auth_cache[token] = (now + settings.auth_cache_ttl_seconds, user)
    current_end_user_id.set(user.user_id)
    return user
