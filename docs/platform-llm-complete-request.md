# 给 `agentplatform` 的需求说明：新增轻量无会话推理接口 `POST /api/llm/complete`

> **提出方**：`student`（知行学伴 · 学生自主学习工作台）
> **背景**：`student-api` 存在大量一次性结构化推理任务（举一反三出题、主观题按步批改、错题提取、中英文作文批改、AI 拍课本制卡、英语多模态跟读评测）。当前必须绕行 `POST /api/chat/sessions` → 完整 Agent Loop → SSE 流式消费 → 文本抠 JSON，存在明显的建会话/工具装载/消息落库开销及 JSON 格式不稳定重试风险。

---

## 1. 建议新增接口契约

### `POST /api/llm/complete`
- **鉴权**：复用现有 `Authorization: Bearer <access_token>`（计入该用户统一用量审计与限流）。
- **定位**：**无会话（stateless）、不走 Agent Loop、不落消息表**的轻量大模型直通接口，原生支持文本 / 图片 / 音频多模态与严格 JSON 输出。

#### Request Body
```json
{
  "system": "你是中国初中八年级数学命题专家...",
  "prompt": "请生成 2 道一元二次方程变式题...",
  "images": ["/api/files/raw?path=..."],
  "audios": ["/api/files/raw?path=..."],
  "response_format": "json_object",
  "temperature": 0.3,
  "max_tokens": 1500,
  "model_tier": "fast"
}
```

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `system` | `string` | 否 | 系统提示词（轻量，不拼装 Agent 工具说明） |
| `prompt` | `string` | 是 | 用户指令 |
| `images` | `list[str]` | 否 | 复用现有 `/api/files/raw` 或 `data:image/*` 校验与内联逻辑 |
| `audios` | `list[str]` | 否 | 复用现有 `/api/files/raw` 或 `data:audio/*`（自动转 16kHz WAV + 路由 `multimodal_model`） |
| `response_format` | `"text" \| "json_object"` | 否 | 默认 `"text"`；为 `"json_object"` 时透传上游 OpenAI 兼容 `response_format: {"type": "json_object"}` |
| `temperature` | `float` | 否 | 默认 `0.3`（结构化出题/判题更稳） |
| `max_tokens` | `int` | 否 | 默认 `2048`，防止冗长输出拖慢耗时 |
| `model_tier` | `"fast" \| "default" \| "strong"` | 否 | 可选路由档位：`fast` 优先走最快小模型（如出题/制卡），`strong` 用于作文详批 |

#### Response Body (`200 OK`)
```json
{
  "content": "{\"questions\": [...]}",
  "parsed_json": { "questions": [...] },
  "model": "glm-5.3-flash",
  "usage": {
    "prompt_tokens": 420,
    "completion_tokens": 310
  },
  "latency_ms": 1480
}
```
*(说明：`parsed_json` 可选，由平台在 `response_format="json_object"` 时顺便解析，或仅返回 `content` 由调用方解析均可。)*

---

## 2. 预期收益
1. **端到端耗时显著下降**：省去 `create_chat_session` 写库、加载 20+ 内置工具定义、Agent 多轮思考/工具探测与 SSE 逐帧拼包，出题与判题体感延迟可大幅降低。
2. **结构化输出稳定性大幅提升**：透传原生 `response_format: {"type": "json_object"}`，避免模型多说废话导致 JSON 解析失败触发二次重试（重试会让耗时直接翻倍）。
3. **域无关、全平台复用**：任何基于 `agentplatform` 的垂直应用（教育、客服、办公提取、质检等）都能复用该接口做后台结构化推理。

---

## 3. `student` 侧对接方式
一旦 `agentplatform` 上线 `POST /api/llm/complete`，`student` 侧仅需改造 [ai_json.py](../api/app/services/ai_json.py) 中的 `run_structured_ai_task`（优先调 `/api/llm/complete`，若返回 404 则自动降级回现有 `/api/chat/sessions` 链路），**全站出题、判题、抽错题、制卡、跟读评测、作文批改 6 个场景一步同时提速**。
