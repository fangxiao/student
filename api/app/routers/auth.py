"""认证代理路由：完全复用 agentplatform 账号体系 (/api/auth/*)。"""

import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from app.core.auth import CurrentUser, clear_auth_cache, get_current_user, prime_auth_cache
from app.core.config import settings
from app.core.platform_client import platform_client
from app.schemas.student import LoginPayload, RegisterPayload

router = APIRouter(prefix="/auth", tags=["auth"])


class DemoLoginPayload(BaseModel):
    account_id: str


def _load_demo_accounts() -> list[dict]:
    try:
        items = json.loads(settings.demo_accounts_json or "[]")
        return items if isinstance(items, list) else []
    except json.JSONDecodeError:
        return []


def _relay_response(upstream_resp, response: Response):
    """透传上游 status、JSON 与 Set-Cookie（用于 refresh token 轮换）。"""
    response.status_code = upstream_resp.status_code
    for cookie_header in upstream_resp.headers.get_list("set-cookie"):
        response.headers.append("set-cookie", cookie_header)
    try:
        return upstream_resp.json()
    except ValueError:
        return {"detail": upstream_resp.text}


@router.get("/demo-accounts")
async def list_demo_accounts() -> list[dict[str, str]]:
    """返回可一键体验的演示账号列表（不含密码）。"""
    return [
        {
            "id": str(a.get("id", "")),
            "label": str(a.get("label", "")),
            "desc": str(a.get("desc", "")),
        }
        for a in _load_demo_accounts()
        if a.get("id") and a.get("email") and a.get("password")
    ]


@router.post("/demo-login")
async def demo_login(payload: DemoLoginPayload, response: Response):
    """后端代为使用演示账号登录，前端零密码暴露。"""
    target = next((a for a in _load_demo_accounts() if a.get("id") == payload.account_id), None)
    if not target:
        raise HTTPException(
            status_code=404,
            detail={"code": "demo_account_not_found", "message": "该演示账号暂不可用"},
        )
    upstream = await platform_client.request(
        "POST",
        "/api/auth/login",
        json_body={"email": target["email"], "password": target["password"]},
    )
    data = _relay_response(upstream, response)
    if upstream.status_code == 200 and isinstance(data, dict):
        token = data.get("access_token") or data.get("token")
        user_obj = data.get("user")
        if token and isinstance(user_obj, dict):
            prime_auth_cache(str(token), user_obj)
    return data


@router.post("/login")
async def login(payload: LoginPayload, response: Response):
    raw_account = payload.email.strip().lower()
    normalized_email = raw_account if "@" in raw_account else f"{raw_account}@163.com"
    upstream = await platform_client.request(
        "POST",
        "/api/auth/login",
        json_body={"email": normalized_email, "password": payload.password.strip()},
    )
    data = _relay_response(upstream, response)
    if upstream.status_code == 200 and isinstance(data, dict):
        token = data.get("access_token") or data.get("token")
        user_obj = data.get("user")
        if token and isinstance(user_obj, dict):
            prime_auth_cache(str(token), user_obj)
    return data


@router.post("/register")
async def register(payload: RegisterPayload, response: Response):
    body = payload.model_dump(exclude_none=True)
    upstream = await platform_client.request("POST", "/api/auth/register", json_body=body)
    return _relay_response(upstream, response)


@router.post("/refresh")
async def refresh(request: Request, response: Response):
    upstream = await platform_client.request(
        "POST", "/api/auth/refresh", cookies=dict(request.cookies)
    )
    data = _relay_response(upstream, response)
    if upstream.status_code == 200 and isinstance(data, dict):
        token = data.get("access_token") or data.get("token")
        user_obj = data.get("user")
        if token and isinstance(user_obj, dict):
            prime_auth_cache(str(token), user_obj)
    return data


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    user: Annotated[CurrentUser, Depends(get_current_user)],
):
    clear_auth_cache(user.access_token)
    upstream = await platform_client.request(
        "POST",
        "/api/auth/logout",
        token=user.access_token,
        cookies=dict(request.cookies),
    )
    return _relay_response(upstream, response)


@router.get("/me")
async def me(user: Annotated[CurrentUser, Depends(get_current_user)]):
    return {
        "id": user.user_id,
        "email": user.email,
        "role": user.role,
    }
