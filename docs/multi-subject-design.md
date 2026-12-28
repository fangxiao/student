# 知行学伴（Student Workbench）— 多学科差异化产品与数据模型设计

> **文档状态**：v1.1 已确认（待按 V2.1 → V2.3 顺序开工）
> **最后更新**：2026-12-14
> **关联文档**：[MVP 架构与产品设计 (architecture-mvp.md)](./architecture-mvp.md) · [原型交互规范 (ui-interaction-spec.md)](./ui-interaction-spec.md)

---

## 1. 背景与设计目标

### 1.1 现状问题
当前 MVP（M0–M4）已跑通完整的通用学习闭环：**拍题框选 → 启发式讲题 → 错题本 → 举一反三变式练 → 艾宾浩斯复习 → 分天学习计划**。

但不同学科的学习规律差异显著，当前将所有学科统一套用「数理化刷题范式」存在明显局限：
1. **英语**的核心痛点是**高频词句记忆、听说跟读与写作表达**，而非仅做选择题变式；
2. **语文**的核心痛点是**古诗文/字词默写、现代文阅读踩分点与作文升格**，无法用“换数字出变式题”解决；
3. **政史地生**更依赖**结构化概念记忆（闪卡/时间轴）与主观大题采分点训练**；
4. 当前 [snap.py](../api/app/routers/snap.py) 的讲题 Prompt 与 [mistakes.py](../api/app/routers/mistakes.py) 的错因枚举偏向理科（几何/函数/受力分析/计算错误），在文科场景下体验不够贴合。

### 1.2 核心设计原则
采用 **「统一学习引擎 + 学科专属能力模块」** 架构：

1. **底座统一，零推翻重写**：学生档案（`student_profile_id`）、艾宾浩斯调度器（`1/2/4/7/15 天`）、今日工作台聚合、学习计划、个人知识库、每日 AI 额度全部复用现有架构。
2. **数据高度抽象，避免学科表爆炸**：不按学科各建一套孤立表，而是用 **3 张核心扩展表**（统一记忆卡 `memory_cards`、语音跟读/听写记录 `audio_attempts`、作文批改 `essay_submissions`）承载全学科差异化能力。
3. **导航保持极简**：保留现有 5 个主入口，通过「学科能力注册表」根据学生档案中勾选的学科动态呈现专属训练工具，避免低年级/偏科学生面对满屏无关功能。

---

## 2. 全学科能力矩阵（Subject Capability Matrix）

将 K12 学科归纳为 **4 类学习范式**，每类匹配最贴合的训练工具与 AI 策略：

| 学科范式 | 覆盖学科 | 核心学习场景 | 专属能力模块 | 复用通用能力 |
| :--- | :--- | :--- | :--- | :--- |
| **数理逻辑类** | 数学、物理、化学 | 思路推导、模型迁移、防计算失误 | 启发式分步讲题 + SVG 图解、验算变式刷题、手写草稿按步批改、**公式/二级结论卡** | 错题本、艾宾浩斯、学习计划 |
| **语言应用类** | 英语 | 词汇积累、语音语感、语法与写作 | **背单词/词组本**（认/拼/听）、**跟读与发音评测**、**英语作文批改润色**、长难句拆解一键加生词 | 艾宾浩斯、拍题、个人知识库 |
| **人文积累类** | 语文 | 诗文背诵、字词基础、阅读与写作 | **古诗文智能挖空默写**、**字词听写**（小初）、**语文作文批改与升格**、阅读踩分点精讲 | 艾宾浩斯、拍题、个人知识库 |
| **文综博物类** | 历史、地理、政治、生物 | 体系记忆、时空脉络、大题规范作答 | **知识点闪卡（Flashcard）**、**主观大题采分点训练** | 错题本、艾宾浩斯、学习计划 |

### 2.1 学科能力注册表（配置驱动）
后端维护一份声明式的 `SUBJECT_CAPABILITIES` 注册表（供前端动态渲染入口、供 Planner 生成合法任务类型）：

```json
{
  "英语": {
    "paradigm": "language",
    "tools": ["vocab", "shadowing", "essay", "snap", "mistakes"],
    "snap_strategy": "english_reading_grammar",
    "sub_error_tags": ["vocabulary", "grammar", "tense", "collocation", "spelling", "comprehension"]
  },
  "语文": {
    "paradigm": "humanities",
    "tools": ["recite", "dictation", "essay", "snap", "mistakes"],
    "snap_strategy": "chinese_reading_classical",
    "sub_error_tags": ["misread_intent", "missing_point", "typo", "classical_word", "rhetoric"]
  },
  "数学": {
    "paradigm": "stem",
    "tools": ["snap", "mistakes", "variant_drill", "formula_cards"],
    "snap_strategy": "stem_socratic_math",
    "sub_error_tags": ["sign_error", "formula_misuse", "missing_case", "aux_line", "calculation"]
  },
  "历史": {
    "paradigm": "knowledge",
    "tools": ["flashcards", "rubric_drill", "snap", "mistakes"],
    "snap_strategy": "social_science_rubric",
    "sub_error_tags": ["timeline_mix", "cause_effect", "missing_keyword", "material_misread"]
  }
}
```

---

## 3. 核心数据模型扩展（PostgreSQL）

> **兼容承诺**：现有 10 张表（[tables.py](../api/app/models/tables.py)）保持零破坏；仅新增 **3 张通用扩展表** 和 **2 处向后兼容的 JSON 字段**。

### 3.1 扩展后实体关系图
```mermaid
erDiagram
    student_profiles ||--o{ mistakes : owns
    student_profiles ||--o{ memory_cards : memorizes
    student_profiles ||--o{ audio_attempts : speaks
    student_profiles ||--o{ essay_submissions : writes
    student_profiles ||--o{ practice_sessions : takes
    student_profiles ||--o{ study_plans : follows

    knowledge_nodes ||--o{ memory_cards : tags
    memory_cards ||--o{ audio_attempts : practiced_by
    study_plans ||--o{ study_plan_tasks : splits_into
```

### 3.2 新增 3 张核心扩展表

#### 表 1：`memory_cards`（统一记忆卡表）
统一承载 **英语单词/短语、语文古诗文/字词、数理公式、政史地生知识点闪卡**，直接复用现有艾宾浩斯引擎（[ebbinghaus.py](../api/app/services/ebbinghaus.py)）。

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `String(32)` PK | 主键 |
| `student_profile_id` | `String(32)` FK | 归属学生档案（带索引） |
| `subject` | `String(32)` | 学科（`英语` / `语文` / `数学` / `历史` 等） |
| `card_type` | `String(24)` | `vocab`（单词/词组）\| `poem`（古诗文）\| `dictation`（字词听写）\| `formula`（公式/模型）\| `flashcard`（通用闪卡） |
| `knowledge_node_id` | `String(32)` FK 可空 | 关联新课标知识点 |
| `unit_tag` | `String(64)` 可空 | 教材单元/篇目标签（如 `人教八上 Unit 3`、`七上·论语十二章`） |
| `front_md` | `Text` | 卡片正面（单词 / 诗题与作者 / 问题 / 公式名称） |
| `back_md` | `Text` | 卡片背面（词义与例句 / 诗文全文 / 答案与解析） |
| `payload_json` | `JSON` | **学科差异化扩展载荷**（见下方 Schema 示例） |
| `source_type` | `String(24)` | `preset`（教材预置）\| `snap`（拍题划词加入）\| `essay`（作文批改沉淀）\| `manual`（手动录入） |
| `mastery_level` | `Integer` | 0 ~ 5（复用艾宾浩斯） |
| `review_stage` | `Integer` | 0 ~ 5（对应 `1 / 2 / 4 / 7 / 15` 天） |
| `next_review_at` | `DateTime(tz)` 可空 | 下次复习时间（索引：`student_profile_id + next_review_at`） |
| `created_at` / `updated_at` | `DateTime(tz)` | 时间戳 |

**`payload_json` 按 `card_type` 的结构约定**：
- `vocab`（英语单词）：
  ```json
  {
    "word": "environment",
    "phonetic": "/ɪnˈvaɪrənmənt/",
    "pos": "n.",
    "meaning_zh": "环境；自然环境",
    "examples": [{"en": "We should protect the environment.", "zh": "我们应该保护环境。"}],
    "collocations": ["protect the environment", "natural environment"],
    "audio_text": "environment"
  }
  ```
- `poem`（语文古诗文）：
  ```json
  {
    "title": "望岳",
    "author": "杜甫",
    "dynasty": "唐",
    "sentences": ["岱宗夫如何？齐鲁青未了。", "造化钟神秀，阴阳割昏晓。"],
    "key_blanks": [{"prompt": "造化钟神秀，________。", "answer": "阴阳割昏晓", "hard_chars": ["割", "昏"]}],
    "appreciation": "写泰山神奇秀丽与巍峨高大。"
  }
  ```
- `dictation`（语文字词听写）：
  ```json
  {
    "word": "酝酿",
    "pinyin": "yùn niàng",
    "hint": "原指造酒的发酵过程，常比喻做准备工作",
    "hard_chars": ["酝", "酿"]
  }
  ```

---

#### 表 2：`audio_attempts`（语音跟读 / 听写 / 背诵记录表）
承载英语跟读评测、英语/语文字词听写、古诗文语音背诵。

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `String(32)` PK | 主键 |
| `student_profile_id` | `String(32)` FK | 归属学生档案 |
| `subject` | `String(32)` | `英语` / `语文` |
| `mode` | `String(24)` | `shadowing`（跟读）\| `dictation`（听写）\| `recitation`（语音背诵） |
| `memory_card_id` | `String(32)` FK 可空 | 关联记忆卡（完成后可推进该卡复习进度） |
| `reference_text` | `Text` | 标准原文（英文句子 / 古诗文 / 听写词表） |
| `audio_file_id` | `String(128)` 可空 | 学生录音文件 ID（复用 `agentplatform /api/files`） |
| `transcript_text` | `Text` 可空 | ASR 识别文本 |
| `overall_score` | `Integer` 可空 | 0 ~ 100 综合得分 |
| `word_scores_json` | `JSON` 可空 | 逐词/逐字评测明细：`[{"word":"protect","status":"good|warn|miss","score":92}]` |
| `ai_feedback_md` | `Text` 可空 | AI 纠音/停顿/易错字点评 |
| `created_at` | `DateTime(tz)` | 创建时间 |

---

#### 表 3：`essay_submissions`（中英文作文批改与升格表）
承载语文记叙文/议论文与英语书面表达的拍照/打字提交、分维度评分、逐句批注与范文升格。

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `String(32)` PK | 主键 |
| `student_profile_id` | `String(32)` FK | 归属学生档案 |
| `subject` | `String(32)` | `语文` / `英语` |
| `title` | `String(128)` | 作文标题 |
| `prompt_text` | `Text` | 题目要求 / 审题材料 / 字数要求 |
| `content_text` | `Text` | 学生作文正文（打字输入或 OCR 识别校对后） |
| `draft_image_file_id` | `String(128)` 可空 | 手写作文原图（复用 `agentplatform /api/files`） |
| `score` | `Integer` 可空 | 得分 |
| `max_score` | `Integer` | 满分（如初中英语 15/20 分，语文 50/60 分） |
| `rubric_scores_json` | `JSON` | 分维度评分（语文：立意/结构/语言/文采；英语：要点/语法/词汇/连贯） |
| `annotations_json` | `JSON` | 逐句批注：`[{"quote":"原句","type":"grammar|wording|highlight","comment":"修改说明","suggestion":"升格句"}]` |
| `polished_md` | `Text` | 升格示范稿（保留学生原意） |
| `extracted_cards_json` | `JSON` | 可一键收入 `memory_cards` 的好词好句 / 地道表达 |
| `kb_synced_at` | `DateTime(tz)` 可空 | 是否已沉淀到个人知识库 |
| `created_at` | `DateTime(tz)` | 创建时间 |

---

### 3.3 现有表轻微向后兼容增量
1. **`mistakes` 表**：新增可选字段 `error_sub_tags_json: JSON`（默认 `[]`），保留原有 `error_type`（`concept | calculation | reading | strategy`）作为跨科统一聚合维度，同时支持各科细粒度错因分析。
2. **`study_plan_tasks` 表**：
   - `task_type` 枚举扩展：`concept | drill | review | summary` → 新增 **`vocab | shadowing | recite | essay | flashcard`**；
   - 新增可选字段 `target_payload_json: JSON`（如 `{"unit_tag": "人教八上 Unit 3", "count": 15}`），点击任务可直接跳转对应学科专项页面并自动带入参数。

---

## 4. 现有链路的分科适配与 AI 插件演进

### 4.1 拍题讲题分科策略路由（`snap.py`）
改造 `_build_socratic_prompt()`，按 `subject` 自动切换启发式教学策略，避免理科模板硬套全科：

| 学科类别 | `hint_first` 首轮启发策略 | `full_solution` 解析结构 |
| :--- | :--- | :--- |
| **数理化** | 拆解已知/隐含条件 + 图形/公式切入点 + 留 1 步小计算 | 分步推导（写清依据）+ 最终答案 + 避坑提醒 |
| **英语** | 拆解核心句型/主谓宾 + 标出关键词汇/时态线索 + 让学生先判断选项或填空 | 逐句翻译/语法解析 + 答案 + **可一键加入生词本的词组列表** |
| **语文** | 拆解题干关键词 + 引导定位原文段落/手法/实词义项 + 留 1 个踩分点自答 | 标准答题框架（分点采分）+ 参考答案 + 答题模板总结 |
| **政史地生** | 定位时空/原理考点 + 引导联想课本核心概念 + 留 1 个关键词自答 | 采分点逐条拆解 + 知识脉络关联 + 易混淆点提醒 |

### 4.2 AI 插件体系演进（`plugins/`）
保持 `agentplatform` 插件域清晰、低耦合：
- **`k12-tutor`**（增强）：内置按学科分发的讲题模板；英语/语文讲题额外支持输出可收集的 `suggested_cards`（生词/词组/古诗名句），一键存入 `memory_cards`。
- **`k12-drill`**（增强）：除原有客观/主观变式题外，新增 **文综大题采分点批改** 技能。
- **`k12-planner`**（增强）：识别学科能力注册表，生成的微任务可混合安排（如英语 5 天计划：Day 1 单元词卡 → Day 2 课文跟读 → Day 3 语法变式 → Day 4 书面表达批改 → Day 5 到期复习）。
- **`k12-language`**（新增插件）：专攻语言类深度能力：
  - `grade_essay`：中英文作文按学段课标分维度评分、逐句批注与保留原意升格；
  - `generate_recite_blanks`：古诗文按易错字与名句自动生成挖空默写题；
  - `evaluate_shadowing`：结合原文与 ASR 转写文本，输出逐词比对与口语改进建议。

---

## 5. 语音与多模态能力方案（依托 `agentplatform` 底座）

英语跟读、单词发音、语文听写涉及语音输入输出，优先复用 `agentplatform` 提供的统一大模型与音频能力；为确保平台接口尚未就绪时前端仍可体验，采用后端可插拔抽象层 `SpeechProvider` + 前端平滑降级：

| 能力 | 首选路径（`agentplatform` 底座） | 降级兜底路径（平台暂未就绪时） |
| :--- | :--- | :--- |
| **标准朗读（TTS）** | 调用 `agentplatform` 统一 TTS 接口生成标准英/美发音及中文听写音频，按内容哈希缓存 | 前端浏览器 Web Speech API（`speechSynthesis`）本地零延迟朗读 |
| **语音识别 / 跟读评测** | 方案 1：直接通过 `agentplatform` 多模态音频对话（`audio` 输入）由大模型同时完成听音评测 + 发音/连读/重音点评；<br/>方案 2：调用 `agentplatform` ASR 转写接口 + `k12-language` 逐词对齐与点评 | 前端浏览器语音识别 / 文本核对模式，保证流程不中断 |

### 5.1 与 `agentplatform` 的音频/多模态能力对齐状态
`agentplatform` 侧已完成核心音频多模态链路，当前对接状态如下：
1. **[已就绪] 音频文件上传与预览**：`POST /api/files/upload` 已放行 `audio/*`（含 `audio/webm;codecs=opus` 及浏览器 `video/webm`）与常见音频扩展名（`.webm/.mp4/.m4a/.mp3/.mpeg/.wav/.ogg/.flac/.aac`），单文件上限 **10MB**；`/api/files/raw` 已补全音频 MIME 兜底，支持浏览器直放。
2. **[已就绪] 多模态音频对话评测**：`POST /api/chat/sessions/{sid}/messages` 已扩展 `audios: list[str]`（每次最多 2 段，支持 `/api/files/raw` URL 或 `data:audio/*`，单段 ≤ 10MB）；`agentplatform` 自动将 `webm/mp4/m4a/ogg` 转为 16kHz WAV 并路由至 `multimodal_model`（OpenAI 兼容 `input_audio`），可直接实现**大模型听音评测与发音/连读/重音点评**。
3. **[暂用前端降级，按需补充] 统一 TTS 合成接口**：`POST /api/audio/tts` 暂未上平台；现阶段前端直接使用浏览器 Web Speech API（`speechSynthesis`）实现零延迟单词发音、课文示范朗读与语文听写报词，后续若需老旧学习机离线/高质量音色再补接平台 TTS。

---

## 6. 前端信息架构与页面规划（保持 5-Tab 极简）

不增加一级导航数量，继续维持 **PC/iPad 侧边栏 + 手机底部 5 Tab**：

| 一级入口 | 路由 | 多学科升级后的承载内容 |
| :--- | :--- | :--- |
| **今日工作台** | `/` | 新增「**今日到期记忆卡**」（单词/古诗/闪卡）与「到期错题」并行展示；提供**按已选学科的快捷工具入口**（如选了英语展示「背单词」「跟读」，选了语文展示「古诗默写」「作文批改」） |
| **拍题与讲题** | `/snap` | 学科切换后自动切换启发式策略；英语/语文讲题结果页额外出现**「+ 收录生词/名句到记忆卡」**快捷按钮 |
| **错题与记忆** | `/mistakes` | 顶部增加二级切换 Tab：**「错题本」** / **「记忆卡库（单词·古诗·公式·闪卡）」**，统一展示艾宾浩斯熟练度与到期状态 |
| **刻意练习室** | `/practice` | 升级为**「学科训练场」**，按学科路由至专项沉浸式训练页：<br/>• `/practice`（原有变式刷题）<br/>• `/practice/vocab`（背单词：认词 / 拼写 / 听音选义）<br/>• `/practice/shadowing`（英语跟读：示范朗读 + 录音 + 逐词绿黄红反馈）<br/>• `/practice/recite`（语文古诗文挖空默写 / 字词听写）<br/>• `/practice/essay`（中英文作文拍照/打字批改与升格）<br/>• `/practice/flashcards`（通用公式/政史地生闪卡） |
| **计划与知识库** | `/plans` | 计划微任务支持直接跳转至上述任意学科专项页；作文好词好句与记忆卡同样支持沉淀到个人知识库 |

---

## 7. API 路由扩展规划

在现有 `api/app/routers/` 基础上，新增 3 个独立路由模块：

- **`/api/cards`**（`routers/cards.py` — 统一记忆卡与复习）
  - `GET /api/cards`（按 `subject` / `card_type` / `unit_tag` / `due_only` 筛选）
  - `POST /api/cards` / `POST /api/cards/batch`（单条创建或从拍题/作文/预置包批量导入）
  - `POST /api/cards/import-from-media`（**拍照/粘贴课本单元词表、古诗文或笔记，由 AI 自动结构化生成一组记忆卡**）
  - `POST /api/cards/{card_id}/review`（提交本次记忆结果 `remembered | fuzzy | forgot` 或拼写/默写文本校验，推进艾宾浩斯进度）
  - `GET /api/cards/presets` & `POST /api/cards/presets/{pack_id}/import`（浏览并一键导入按学段/学科预置的精选单词包与必背古诗文包）
- **`/api/audio`**（`routers/audio.py` — 跟读与听写）
  - `POST /api/audio/shadowing/evaluate`（上传录音 + 原文，返回转写、逐词得分与 AI 点评）
  - `POST /api/audio/tts`（可选后端 TTS 兜底，供老旧学习机浏览器使用）
  - `GET /api/audio/attempts`（历史跟读/听写记录）
- **`/api/essays`**（`routers/essays.py` — 中英文作文批改）
  - `POST /api/essays/grade`（提交作文正文或手写作文图片，返回分维度评分、逐句批注与升格稿）
  - `GET /api/essays` / `GET /api/essays/{essay_id}`（作文历史档案与进步曲线）
  - `POST /api/essays/{essay_id}/collect-cards`（一键将作文中提取的好词好句/地道表达存入 `memory_cards`）

---

## 8. 分阶段落地路线图（已对齐决策）

| 迭代 | 核心交付 | 验收闭环 |
| :--- | :--- | :--- |
| **V2.1 · 分科底座与统一记忆卡** | 1. 落地学科能力注册表与 `snap.py` 分科讲题路由；<br/>2. 新增 `memory_cards` 表 + `/api/cards` 接口（含艾宾浩斯复习、精选预置种子包导入 + **拍照/文本 AI 一键生成卡组**）；<br/>3. `mistakes` / `study_plan_tasks` 增量迁移；<br/>4. 首页与 `/mistakes` 聚合展示到期记忆卡与学科快捷工具入口 | 拍一道英语/语文题能按对应学科策略讲解；可导入预置包或拍课本词表/古诗生成卡组，并按艾宾浩斯节奏复习 |
| **V2.2 · 英语 + 语文核心闭环（同步推进）** | 1. **英语**：`/practice/vocab`（认词/拼写/听音三模式）+ `audio_attempts` 与 `/practice/shadowing`（对接 `agentplatform` 语音/多模态能力，带浏览器 TTS 降级）+ 拍题一键加生词本；<br/>2. **语文**：`/practice/recite`（古诗文智能挖空默写 + 易错字标红 + 字词听写）；<br/>3. **中英文作文**：`essay_submissions` 与 `/practice/essay`（拍照/打字提交 → 分维度评分、逐句批注、升格示范 + 好词好句一键入卡） | 英语可完成「背单词 → 跟读评测 → 英语作文批改」；语文可完成「古诗文默写/听写 → 语文作文批改升格」，全部联动艾宾浩斯与个人知识库 |
| **V2.3 · 文综扩展与计划深度联动** | 1. 新增 `/practice/flashcards`（数理公式卡 + 政史地生概念闪卡）；<br/>2. `k12-drill` 新增文综大题采分点训练；<br/>3. `k12-planner` 生成多学科混合微任务计划并支持一键跳转对应专项训练页 | 选了政史地生/数理化的学生均可在计划与训练场中使用专属工具 |

---

## 9. 已确认决策记录

1. **首批落地学科**：**英语 + 语文核心版同步推进**（V2.1 先搭共同底座，V2.2 同步交付英语背单词/跟读与语文古诗文默写/中英文作文批改）。
2. **记忆卡内容供给**：**预置精选包 + AI 拍照/文本生成双轨并行**（既提供典型学段高频词/必背古诗种子包开箱即用，也支持拍课本单元表一键生成个人卡组）。
3. **语音与跟读方案**：**优先对接 `agentplatform` 平台大模型音频/TTS/ASR 能力**（需求清单见第 5.1 节），平台接口就绪前后端保留可插拔适配层与浏览器 TTS 兜底，确保前端先跑通不阻塞。
