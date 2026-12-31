"""AgentPlatform 统一底座 HTTP 客户端（透传用户 Bearer Token，含文件与 SSE 代理）。"""

import contextvars
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.config import settings

APP_ID = "student"

current_request_id: contextvars.ContextVar[str] = contextvars.ContextVar(
    "current_request_id", default=""
)
current_end_user_id: contextvars.ContextVar[str] = contextvars.ContextVar(
    "current_end_user_id", default=""
)


class PlatformClient:
    """封装对 agentplatform (/api/*) 的所有调用，保持与底座松耦合。"""

    def __init__(self, base_url: str | None = None, timeout: float = 60.0) -> None:
        self.base_url = (base_url or settings.platform_base_url).rstrip("/")
        self.timeout = timeout
        self._plugin_cache: dict[str, tuple[float, str | None]] = {}
        self._plugin_cache_ttl = 300.0
        self._app_config_cache: tuple[float, dict[str, Any]] | None = None
        self._app_config_ttl = 300.0

    def _headers(self, token: str | None = None) -> dict[str, str]:
        headers: dict[str, str] = {
            "Accept": "application/json",
            "X-App-Id": APP_ID,
        }
        if token:
            headers["Authorization"] = f"Bearer {token}"
        req_id = current_request_id.get()
        if req_id:
            headers["X-Request-Id"] = req_id
        end_user_id = current_end_user_id.get()
        if end_user_id:
            headers["X-End-User-Id"] = end_user_id
        return headers

    async def request(
        self,
        method: str,
        path: str,
        *,
        token: str | None = None,
        json_body: dict[str, Any] | None = None,
        cookies: dict[str, str] | None = None,
    ) -> httpx.Response:
        async with httpx.AsyncClient(base_url=self.base_url, timeout=self.timeout) as client:
            return await client.request(
                method,
                path,
                headers=self._headers(token),
                json=json_body,
                cookies=cookies,
            )

    async def get_me(self, token: str) -> dict[str, Any] | None:
        resp = await self.request("GET", "/api/auth/me", token=token)
        if resp.status_code == 200:
            return resp.json()
        return None

    async def create_personal_kb(self, token: str, name: str) -> str | None:
        """为学生自动初始化一个个人学习知识库（失败不阻断建档）。"""
        try:
            resp = await self.request(
                "POST",
                "/api/kb/kbs",
                token=token,
                json_body={
                    "name": name,
                    "description": "学生自主学习工作台自动沉淀的错题避坑卡与笔记",
                },
            )
            if resp.status_code in (200, 201):
                data = resp.json()
                kb_id = data.get("id")
                if kb_id:
                    await self.request("POST", f"/api/kb/kbs/{kb_id}/personal-default", token=token)
                return kb_id
        except Exception:
            return None
        return None

    async def upload_file(
        self,
        token: str,
        *,
        filename: str,
        content: bytes,
        content_type: str,
    ) -> httpx.Response:
        headers = self._headers(token)
        headers.pop("Accept", None)
        async with httpx.AsyncClient(base_url=self.base_url, timeout=self.timeout) as client:
            return await client.post(
                "/api/files/upload",
                headers=headers,
                files={"file": (filename, content, content_type)},
            )

    async def fetch_binary(self, path: str, query_string: str) -> httpx.Response:
        url = f"{path}?{query_string}" if query_string else path
        async with httpx.AsyncClient(base_url=self.base_url, timeout=self.timeout) as client:
            return await client.get(url)

    async def resolve_plugin_id(self, token: str, plugin_name: str) -> str | None:
        """按插件 name 查找已部署插件 ID（带 5 分钟短缓存）；未部署则返回 None 优雅降级。"""
        now = time.monotonic()
        cached = self._plugin_cache.get(plugin_name)
        if cached and now - cached[0] < self._plugin_cache_ttl:
            return cached[1]
        resolved: str | None = None
        try:
            resp = await self.request("GET", "/api/assistants", token=token)
            if resp.status_code == 200:
                items = resp.json()
                if isinstance(items, list):
                    for item in items:
                        if item.get("name") == plugin_name and item.get("id"):
                            resolved = str(item["id"])
                            break
        except Exception:
            return None
        self._plugin_cache[plugin_name] = (now, resolved)
        return resolved

    async def create_chat_session(
        self,
        token: str,
        *,
        plugin_id: str | None = None,
        mounted_kb_ids: list[str] | None = None,
    ) -> httpx.Response:
        body: dict[str, Any] = {
            "plugin_id": plugin_id,
            "mounted_kb_ids": mounted_kb_ids or [],
        }
        return await self.request("POST", "/api/chat/sessions", token=token, json_body=body)

    async def llm_complete(
        self,
        token: str,
        *,
        prompt: str,
        system: str | None = None,
        images: list[str] | None = None,
        audios: list[str] | None = None,
        response_format: str = "json_object",
        temperature: float = 0.3,
        max_tokens: int = 2048,
        model_tier: str = "fast",
    ) -> httpx.Response:
        """调用 agentplatform 无会话轻量直通推理接口 POST /api/llm/complete。"""
        body: dict[str, Any] = {
            "prompt": prompt,
            "response_format": response_format,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "model_tier": model_tier,
        }
        if system:
            body["system"] = system
        if images:
            body["images"] = images
        if audios:
            body["audios"] = audios
        timeout = httpx.Timeout(connect=15.0, read=120.0, write=30.0, pool=15.0)
        async with httpx.AsyncClient(base_url=self.base_url, timeout=timeout) as client:
            return await client.post(
                "/api/llm/complete",
                headers=self._headers(token),
                json=body,
            )

    async def synthesize_tts(
        self,
        token: str,
        *,
        text: str,
        lang: str = "en-GB",
        speed: float = 1.0,
    ) -> httpx.Response:
        """代理调用 agentplatform 统一神经语音 TTS 接口 POST /api/audio/tts。"""
        timeout = httpx.Timeout(connect=10.0, read=60.0, write=15.0, pool=10.0)
        headers = self._headers(token)
        headers["Accept"] = "*/*"
        async with httpx.AsyncClient(base_url=self.base_url, timeout=timeout) as client:
            return await client.post(
                "/api/audio/tts",
                headers=headers,
                json={"text": text, "lang": lang, "speed": speed},
            )

    async def transcribe_audio(
        self,
        token: str,
        *,
        filename: str,
        content: bytes,
        content_type: str,
        lang: str = "zh",
        context: str = "",
    ) -> httpx.Response:
        """代理调用 agentplatform 统一语音转文字接口 POST /api/voice/asr。"""
        timeout = httpx.Timeout(connect=10.0, read=60.0, write=30.0, pool=10.0)
        headers = self._headers(token)
        headers.pop("Accept", None)
        form_data: dict[str, str] = {"lang": lang}
        if context:
            form_data["context"] = context[:300]
        async with httpx.AsyncClient(base_url=self.base_url, timeout=timeout) as client:
            return await client.post(
                "/api/voice/asr",
                headers=headers,
                data=form_data,
                files={"file": (filename, content, content_type)},
            )

    async def stream_chat_message(
        self,
        token: str,
        *,
        session_id: str,
        content: str,
        images: list[str] | None = None,
        docs: list[str] | None = None,
        audios: list[str] | None = None,
    ) -> AsyncIterator[bytes]:
        payload: dict[str, Any] = {
            "content": content,
            "images": images or [],
            "docs": docs or [],
        }
        if audios:
            payload["audios"] = audios
        stream_timeout = httpx.Timeout(connect=15.0, read=180.0, write=30.0, pool=15.0)
        stream_headers = self._headers(token)
        stream_headers["Accept"] = "text/event-stream"
        async with (
            httpx.AsyncClient(base_url=self.base_url, timeout=stream_timeout) as client,
            client.stream(
                "POST",
                f"/api/chat/sessions/{session_id}/messages",
                headers=stream_headers,
                json=payload,
            ) as resp,
        ):
            if resp.status_code >= 400:
                err_bytes = await resp.aread()
                msg = err_bytes.decode("utf-8", errors="ignore")[:300]
                yield (
                    f'event: error\ndata: {{"code":"upstream_error","message":{msg!r}}}\n\n'
                ).encode()
                return
            async for chunk in resp.aiter_bytes():
                if chunk:
                    yield chunk

    async def submit_ops_feedback(
        self,
        token: str,
        *,
        rating: int,
        category: str,
        comment: str = "",
        input_excerpt: str = "",
        output_excerpt: str = "",
    ) -> None:
        """静默上报点赞/点踩与 Bad Case 到平台 POST /api/ops/feedback，失败不阻断业务。"""
        try:
            await self.request(
                "POST",
                "/api/ops/feedback",
                token=token,
                json_body={
                    "rating": rating,
                    "category": category,
                    "comment": comment[:500],
                    "input_excerpt": input_excerpt[:1000],
                    "output_excerpt": output_excerpt[:1000],
                },
            )
        except Exception:
            return

    async def decide(
        self,
        token: str,
        *,
        state: str | dict[str, Any],
        question: str,
        criteria: dict[str, str] | None = None,
        timeout_sec: float = 4.0,
    ) -> dict[str, Any] | None:
        """调用平台 150ms 级 System 1 决策模型 POST /v1/decide（失败静默返回 None，绝不阻断业务）。"""
        payload: dict[str, Any] = {"state": state, "question": question}
        if criteria is not None:
            payload["criteria"] = criteria
        try:
            timeout = httpx.Timeout(connect=3.0, read=timeout_sec, write=3.0, pool=3.0)
            async with httpx.AsyncClient(base_url=self.base_url, timeout=timeout) as client:
                resp = await client.post(
                    "/v1/decide",
                    headers=self._headers(token),
                    json=payload,
                )
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data, dict) and data.get("ok") is True:
                    return data
        except Exception:
            return None
        return None

    async def get_app_config(self) -> dict[str, Any]:
        """拉取平台公开热配置 GET /api/ops/config/student（5 分钟本地缓存，失败返回空字典）。"""
        now = time.monotonic()
        if self._app_config_cache and now - self._app_config_cache[0] < self._app_config_ttl:
            return self._app_config_cache[1]
        cfg: dict[str, Any] = {}
        try:
            timeout = httpx.Timeout(connect=2.0, read=3.0, write=2.0, pool=2.0)
            async with httpx.AsyncClient(base_url=self.base_url, timeout=timeout) as client:
                resp = await client.get(f"/api/ops/config/{APP_ID}", headers=self._headers())
            if resp.status_code == 200:
                body = resp.json()
                if isinstance(body, dict) and isinstance(body.get("config"), dict):
                    cfg = body["config"]
        except Exception:
            cfg = {}
        self._app_config_cache = (now, cfg)
        return cfg

    async def resolve_edition_kb_id(
        self, stage: str, subject: str, edition: str
    ) -> str | None:
        """根据平台热配置 edition_kb_map 动态解析对应 (学段, 学科, 版本) 的公共课标知识库 ID（防串版本）。"""
        cfg = await self.get_app_config()
        kb_map = cfg.get("edition_kb_map")
        if not isinstance(kb_map, dict) or not kb_map:
            return None
        # 支持精确键 stage:subject:edition 以及统一版通配 *:subject:edition
        for key in (
            f"{stage}:{subject}:{edition}",
            f"*:{subject}:{edition}",
            f"{stage}:{subject}:*",
        ):
            kb_id = kb_map.get(key)
            if isinstance(kb_id, str) and kb_id.strip():
                return kb_id.strip()
        return None

    async def points_request(
        self,
        method: str,
        path: str,
        token: str,
        *,
        end_user_id: str,
        json_body: dict[str, Any] | None = None,
    ) -> httpx.Response:
        """代理墨枢统一积分账本接口（/api/points/*），透传 JWT + X-App-Id: student + X-End-User-Id。"""
        headers = {
            "Accept": "application/json",
            "Authorization": f"Bearer {token}",
            "X-App-Id": APP_ID,
            "X-End-User-Id": str(end_user_id),
        }
        req_id = current_request_id.get()
        if req_id:
            headers["X-Request-Id"] = req_id
        timeout = httpx.Timeout(connect=5.0, read=15.0, write=5.0, pool=5.0)
        async with httpx.AsyncClient(base_url=self.base_url, timeout=timeout) as client:
            return await client.request(method, path, headers=headers, json=json_body)


platform_client = PlatformClient()
