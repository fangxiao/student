/** 标准 SSE 流读取器（适配 agentplatform / student-api 流式讲题事件）。 */

import { ApiError, getToken, tryRefreshToken } from "@/lib/api";

export interface StreamHandlers {
  onStatus?: (text: string) => void;
  onDelta?: (chunk: string) => void;
  onImageUrl?: (url: string) => void;
  onDone?: () => void;
  onError?: (message: string) => void;
}

export async function streamSnapExplain(
  sessionId: string,
  payload: {
    subject: string;
    mode: "hint_first" | "next_hint" | "full_solution" | "followup";
    prompt?: string;
    images?: string[];
    audios?: string[];
  },
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res = await fetch(`/api/snap/sessions/${sessionId}/explain`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    credentials: "include",
    signal,
  });

  if (res.status === 401) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      headers.Authorization = `Bearer ${refreshed}`;
      res = await fetch(`/api/snap/sessions/${sessionId}/explain`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        credentials: "include",
        signal,
      });
    }
  }

  if (!res.ok) {
    let message = `讲题请求失败 (${res.status})`;
    let code = "http_error";
    try {
      const err = await res.json();
      code = err?.error?.code || code;
      message = err?.error?.message || message;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, code, message);
  }

  if (typeof window !== "undefined") {
    const chargedRaw = res.headers.get("X-Points-Charged");
    const charged = chargedRaw ? Number(chargedRaw) : 0;
    if (Number.isFinite(charged) && charged > 0) {
      const balRaw = res.headers.get("X-Points-Balance");
      const balance = balRaw !== null && balRaw !== "" ? Number(balRaw) : null;
      window.dispatchEvent(
        new CustomEvent("zhixing:points-charged", {
          detail: { charged, balance: balance !== null && Number.isFinite(balance) ? balance : null },
        })
      );
    }
  }

  const reader = res.body?.getReader();
  if (!reader) {
    handlers.onError?.("当前浏览器不支持流式响应");
    return;
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line === "") {
        currentEvent = "message";
        continue;
      }
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
        continue;
      }
      if (!line.startsWith("data:")) continue;

      const dataStr = line.slice(5).trim();
      if (!dataStr) continue;

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        // fallback plain text
      }

      if (currentEvent === "status") {
        const text = (parsed?.text as string) || "正在思考…";
        handlers.onStatus?.(text);
      } else if (currentEvent === "delta") {
        const text =
          (parsed?.text as string) ??
          (parsed?.content as string) ??
          (parsed?.delta as string) ??
          "";
        if (text) handlers.onDelta?.(text);
      } else if (currentEvent === "block") {
        const bType = parsed?.type as string | undefined;
        if (bType === "image" && typeof parsed?.url === "string") {
          handlers.onImageUrl?.(parsed.url);
        } else if (bType === "markdown" && typeof parsed?.content === "string") {
          handlers.onDelta?.(`\n${parsed.content}\n`);
        }
      } else if (currentEvent === "error") {
        const msg = (parsed?.message as string) || "AI 生成出现异常，请重试";
        handlers.onError?.(msg);
      } else if (currentEvent === "done") {
        handlers.onDone?.();
      }
    }
  }
}
