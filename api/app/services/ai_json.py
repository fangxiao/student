"""通过 agentplatform 执行一次性结构化 JSON 推理（优先走轻量直通 /api/llm/complete，降级回会话 SSE）。"""

import json
import logging
import re
import time
from typing import Any

import httpx

from app.core.platform_client import platform_client
from app.services.observability import runtime_metrics

logger = logging.getLogger(__name__)


def extract_json_object(text: str) -> dict[str, Any] | None:
    """从 LLM 输出中鲁棒提取 JSON 对象（兼容 ```json ... ``` 围栏）。"""
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(cleaned[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            return None
    return None


async def run_structured_ai_task(
    token: str,
    *,
    prompt: str,
    system: str | None = None,
    plugin_name: str | None = None,
    mounted_kb_ids: list[str] | None = None,
    images: list[str] | None = None,
    audios: list[str] | None = None,
    model_tier: str = "fast",
    temperature: float = 0.3,
    max_tokens: int = 2048,
) -> tuple[dict[str, Any] | None, str]:
    """优先调用 /api/llm/complete（无会话、原生 JSON 模式）；若需挂 KB 或接口不可用则降级回会话 SSE。"""
    if not mounted_kb_ids:
        t0 = time.monotonic()
        try:
            resp = await platform_client.llm_complete(
                token,
                prompt=prompt,
                system=system,
                images=images or [],
                audios=audios or [],
                response_format="json_object",
                temperature=temperature,
                max_tokens=max_tokens,
                model_tier=model_tier,
            )
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            if resp.status_code == 200:
                runtime_metrics.record_llm(ok=True, latency_ms=elapsed_ms)
                data = resp.json()
                content = str(data.get("content") or "")
                parsed = data.get("parsed_json")
                if isinstance(parsed, dict):
                    return parsed, content
                return extract_json_object(content), content
            runtime_metrics.record_llm(ok=False, latency_ms=elapsed_ms)
            logger.warning(
                "llm_complete returned %d in %dms (tier=%s), falling back to chat session",
                resp.status_code,
                elapsed_ms,
                model_tier,
            )
        except httpx.HTTPError as exc:
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            runtime_metrics.record_llm(ok=False, latency_ms=elapsed_ms)
            logger.warning("llm_complete error in %dms: %s", elapsed_ms, exc)

    # 降级路径（或需要挂载个人知识库 RAG 时）：临时会话 + SSE
    plugin_id = (
        await platform_client.resolve_plugin_id(token, plugin_name) if plugin_name else None
    )
    sess_resp = await platform_client.create_chat_session(
        token, plugin_id=plugin_id, mounted_kb_ids=mounted_kb_ids or []
    )
    if sess_resp.status_code >= 400:
        return None, ""
    sid = str(sess_resp.json()["id"])

    chunks: list[str] = []
    buf = ""
    current_event = "message"
    async for raw in platform_client.stream_chat_message(
        token,
        session_id=sid,
        content=prompt,
        images=images or [],
        audios=audios or [],
    ):
        buf += raw.decode("utf-8", errors="ignore")
        lines = buf.splitlines()
        if not buf.endswith(("\n", "\r")):
            buf = lines.pop() if lines else ""
        else:
            buf = ""
        for line in lines:
            line = line.rstrip("\r")
            if not line:
                current_event = "message"
                continue
            if line.startswith("event:"):
                current_event = line[6:].strip()
                continue
            if not line.startswith("data:"):
                continue
            data_str = line[5:].strip()
            try:
                obj = json.loads(data_str)
            except json.JSONDecodeError:
                continue
            if current_event == "delta":
                piece = obj.get("text") or obj.get("content") or obj.get("delta") or ""
                if piece:
                    chunks.append(str(piece))
            elif (
                current_event == "block"
                and obj.get("type") == "markdown"
                and obj.get("content")
            ):
                chunks.append(str(obj["content"]))

    full_text = "".join(chunks)
    return extract_json_object(full_text), full_text
