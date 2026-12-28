# 学生学习工作台（Student Workbench）— MVP 架构与产品设计文档

> **文档状态**：v1.0 草案（待评审）
> **最后更新**：2026-12-08
> **项目目录**：`/Users/admin/work/project/student`
> **依赖底座**：`agentplatform`（统一身份中心 + AI 能力引擎）
> **配套原型与交互**：[可点击高保真原型 (prototype.html)](./prototype.html) · [原型交互规范 (ui-interaction-spec.md)](./ui-interaction-spec.md)

---

## 1. 产品定位与演进边界

### 1.1 产品定位
面向**全国小学至高中（K12）全学科**学生的 **AI 自主学习与刻意练习工作台**。
区别于通用 AI 对话工具（如 WorkBuddy），本产品以**「错题归因 → 启发式讲题 → 举一反三 → 刻意练习 → 艾宾浩斯复习 → 知识点学习计划」**为核心学习闭环，定位为**高效自主学习工具**（非学科培训机构，不提供真人辅导）。

### 1.2 终端覆盖
- **核心终端**：iPad、安卓学习机、PC 浏览器、手机浏览器（响应式 Web + PWA）。
- **设计原则**：平板/学习机横屏优先（分栏看题+作答），手机端优先「拍照录题 + 碎片复习」，大触控热区、兼容老旧学习机浏览器内核。

### 1.3 三阶段演进路线
| 阶段 | 目标与范围 | 商业/资质状态 |
| :--- | :--- | :--- |
| **Phase 1（当前 MVP）** | 打透**学生端**全学习闭环：拍题框选讲题、错题本、举一反三、出题判题、艾宾浩斯复习、知识点学习计划、个人知识库沉淀 | 个人开发者免费内测（邀请码 + 每日限额），不接支付 |
| **Phase 2** | 上线**家长手机端**（扫码绑定孩子、每日/每周学情简报、薄弱点雷达、一键发巩固练）+ 定时复习提醒 | 跑通留存后注册有限公司，切企业备案与支付/短信 |
| **Phase 3** | 上线**老师端**（班级管理、共性错题统计、按知识点一键出变式卷）+ 公共题库/教材知识库深化 | 正式规模化运营 |

---

## 2. 总体系统架构与职责划分

采用 **「独立前端 + 轻量教育业务后端 + AgentPlatform 统一底座」** 三层架构，确保 `agentplatform` 保持域无关纯净，未来其他垂直产品也可复用同一套账号与 AI 底座。

```mermaid
flowchart TB
    subgraph Client["客户端（iPad / 学习机 / PC / 手机 · Next.js + PWA）"]
        UI_Today["今日工作台<br/>待复习 / 学习计划"]
        UI_Snap["拍题与卷子解析<br/>裁剪压缩 / 启发讲题"]
        UI_Mistake["错题本与举一反三<br/>刻意练习 / 判题"]
        UI_Plan["学习计划与个人知识库"]
    end

    subgraph StudentAPI["student-api 教育业务后端（FastAPI + PostgreSQL 独立库）"]
        AuthGW["鉴权中间件<br/>校验 agentplatform JWT"]
        Quota["准入与限额中间件<br/>每日额度 / 用量审计"]
        ProfileSvc["学生画像与关系域<br/>student_profile_id"]
        MistakeSvc["错题本与艾宾浩斯引擎"]
        DrillSvc["出题 / 验算 / 判题状态机"]
        PlanSvc["知识点树与学习计划域"]
        PlatformClient["AgentPlatform Client<br/>透传 Bearer Token"]
    end

    subgraph Platform["agentplatform 统一底座"]
        P_Auth["统一账号中心<br/>/api/auth/*"]
        P_Chat["对话与插件调度<br/>/api/chat/*"]
        P_Plugins["K12 通用能力插件<br/>k12-tutor / k12-drill / k12-planner"]
        P_Tools["内置公共能力<br/>tool:html_render / pdf_parse / kb_search"]
        P_KB["知识库 pgvector<br/>公共课标库 + 个人笔记库"]
        P_Files["文件与视觉解析<br/>/api/files/*"]
    end

    Client --> AuthGW
    AuthGW --> Quota
    Quota --> ProfileSvc & MistakeSvc & DrillSvc & PlanSvc
    ProfileSvc & MistakeSvc & DrillSvc & PlanSvc --> PlatformClient
    AuthGW -.->|"登录/刷新/验签"| P_Auth
    PlatformClient --> P_Chat & P_KB & P_Files
    P_Chat --> P_Plugins --> P_Tools
```

### 2.1 Monorepo 目录规划
```text
student/
├── docs/                    # 架构、数据模型、接口契约与迭代文档
│   └── architecture-mvp.md
├── api/                     # 教育业务后端 (FastAPI + SQLAlchemy 2.0 + Alembic)
│   ├── app/
│   │   ├── core/            # 配置、JWT 鉴权、限额与审计中间件、Platform HTTP Client
│   │   ├── models/          # SQLAlchemy ORM 模型
│   │   ├── schemas/         # Pydantic 请求/响应与标准题目 Schema
│   │   ├── services/        # 错题本、艾宾浩斯、出题验算、判题、学习计划、KB 同步
│   │   └── routers/         # REST + SSE 路由
│   ├── migrations/          # Alembic 数据库迁移
│   ├── seeds/               # 小初高新课标一/二级知识点种子 JSON
│   └── pyproject.toml
├── web/                     # 响应式前端 (Next.js + TypeScript + Tailwind + KaTeX + PWA)
│   ├── app/                 # 页面路由
│   ├── components/          # 拍照框选裁剪、LaTeX/SVG 渲染、刷题卡、判题反馈
│   └── lib/                 # API Client、SSE 流处理、前端图片压缩
├── plugins/                 # 部署到 agentplatform 的通用 K12 能力插件
│   ├── k12-tutor/           # 启发式讲题 + 错题结构化提取 + html_render 图解
│   ├── k12-drill/           # 举一反三变式出题 + 答案验算 + 主观题按步批改
│   └── k12-planner/         # 薄弱点诊断 + 分天知识点学习计划生成
└── docker-compose.yml       # 本地联调编排（student-pg / student-api / student-web）
```

---

## 3. 与 `agentplatform` 的集成契约

### 3.1 统一账号与鉴权（零重复用户表）
- `student-api` **不存储密码、不维护独立用户表**，所有登录/注册/刷新请求由 `student-api` 反向代理至 `agentplatform`：
  - `POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/refresh`、`POST /api/auth/logout`、`GET /api/auth/me`
- 鉴权方式：
  - `student-api` 解析前端传来的 `Authorization: Bearer <access_token>`，通过 `GET /api/auth/me`（带 60s 短缓存）或同源 `JWT_SECRET` 验签，提取权威 `platform_user_id`。
  - 后续调用 `agentplatform` 的对话、知识库、文件接口时，**原样透传该 Bearer Token**，所有会话、文件、个人知识库天然归属该统一账号。
- 未来扩展：当 `agentplatform` 补充手机号/微信登录时，`student` 侧零代码改动自动受益。

### 3.2 复用的 `agentplatform` API 清单
| 业务场景 | 调用的 `agentplatform` 端点 | 说明 |
| :--- | :--- | :--- |
| 登录/身份校验 | `/api/auth/login`, `/api/auth/register`, `/api/auth/refresh`, `/api/auth/me` | 复用双令牌认证体系 |
| 拍照/草稿/讲义上传 | `POST /api/files/upload`, `GET /api/files/img`, `GET /api/files/sign` | 存储裁剪后的题目图、作答草稿图、讲义 PDF |
| 讲题/追问/出题/判题 | `POST /api/chat/sessions`, `POST /api/chat/sessions/{sid}/messages` (SSE) | 挂载对应 K12 能力插件执行流式推理 |
| 个人知识库初始化 | `POST /api/kb/kbs`, `POST /api/kb/kbs/{kb_id}/personal-default` | 首次创建学生档案时自动建默认个人学习库 |
| 知识库自动沉淀 | `POST /api/kb/kbs/{kb_id}/documents/from-text`, `POST /api/files/{file_id}/ingest` | 错题避坑卡、解题套路、讲义自动入库 |
| 公共课标/个人库检索 | `GET /api/kb/public`, `POST /api/kb/kbs/{kb_id}/search` | 讲题与出学习计划时注入相关笔记与历史错因 |

### 3.3 通用 K12 能力插件设计（取代按地区单科拆插件）
遵循 `agentplatform` 的插件分层原则，所有教育领域 Prompt 与工具封装在 `student/plugins/` 下，通过 `agentplatform deploy` 部署：

1. **`k12-tutor`（启发式讲题与错题提取引擎）**
   - 依赖：`tool:html_render@^1.0`（几何/函数/物理电路与受力图精确 SVG 渲染）、`kb_search`。
   - 输入上下文：学生画像（学段/年级/学科/教材版本）+ 题目图片/文本 + 个人库检索到的历史薄弱点。
   - 行为约束：默认先给思路引导与关键一步提示（防直接抄答案），支持学生点「再提示一步 / 看完整解析」；同时提供结构化提取能力，输出标准错题 JSON（题干 LaTeX、知识点、错因分类、避坑总结）。
2. **`k12-drill`（举一反三与按步判题引擎）**
   - 依赖：`tool:html_render@^1.0` + 内置确定性验算工具（Python 数值/代数校验，用于数理化计算题出题自检）。
   - 能力 1：**变式题生成**（支持 `same_pattern` 同型换数 / `new_context` 换情境 / `advanced` 进阶拓展），输出严格 JSON Schema。
   - 能力 2：**主观题按步判题**（接收原题 + 标准解析 + 学生文字或手写草稿图），定位具体出错步骤与错因类型。
3. **`k12-planner`（薄弱点诊断与学习计划引擎）**
   - 输入：学生近期错题分布 + 知识点掌握度 + 目标主题/时间周期。
   - 输出：结构化分天微任务计划（每日 15~30 分钟：概念回顾 → 基础巩固 → 变式攻关 → 错题复盘）。

---

## 4. 核心数据模型设计（PostgreSQL）

> **防返工核心原则**：
> 1. 所有学习业务表一律挂载 **`student_profile_id`** 而非直接绑死 `platform_user_id`（未来家长绑定多孩、老师查看班级学生，零表结构重构）。
> 2. 预留 `usage_logs` 与 `user_quotas` 表，阶段 1 做防刷限额与成本统计，阶段 2 无缝扩展为付费权益账本。

### 4.1 实体关系概览
```mermaid
erDiagram
    student_profiles ||--o{ mistakes : owns
    student_profiles ||--o{ practice_sessions : takes
    student_profiles ||--o{ study_plans : follows
    student_profiles ||--o{ user_quotas : has
    knowledge_nodes ||--o{ mistakes : tags
    knowledge_nodes ||--o{ questions : tags
    mistakes ||--o{ questions : derives_variants
    practice_sessions ||--o{ practice_items : contains
    questions ||--o{ practice_items : instantiated_as
    study_plans ||--o{ study_plan_tasks : splits_into
```

### 4.2 核心表结构清单

| 表名 | 核心字段 | 设计要点 |
| :--- | :--- | :--- |
| **`student_profiles`** | `id`, `platform_user_id`, `nickname`, `stage`(primary/middle/high), `grade`(1-12), `region`, `textbook_version`, `subjects_json`, `personal_kb_id`, `created_at` | 不存真实姓名/学校/身份证（隐私最小化）；一个账号可预留多档案 |
| **`knowledge_nodes`** | `id`, `stage`, `subject`, `parent_id`, `code`, `name`, `level`(1/2/3), `sort_order` | 预置全国新课标一/二级标准节点，保证错题统计与计划不发散 |
| **`mistakes`** | `id`, `student_profile_id`, `subject`, `knowledge_node_id`, `sub_topic`, `source_type`(photo/paper/practice), `image_file_id`, `stem_md`, `analysis_md`, `summary_tip`, `error_type`(concept/calculation/reading/strategy), `difficulty`(1-5), `mastery_level`(0-5), `review_stage`(0-5), `next_review_at`, `platform_session_id`, `kb_synced_at`, `created_at` | 错题核心真相源；支持 LaTeX；内置艾宾浩斯状态机字段 |
| **`questions`** | `id`, `student_profile_id`, `origin_mistake_id`(可空), `subject`, `knowledge_node_id`, `variant_type`(original/same_pattern/new_context/advanced), `question_type`(single_choice/multi_choice/fill_blank/subjective), `stem_md`, `options_json`, `answer_json`, `solution_md`, `diagram_file_id`, `verified`(bool), `created_at` | 标准结构化题库；`verified=true` 表示已通过验算校验 |
| **`practice_sessions`** | `id`, `student_profile_id`, `mode`(review/variant/topic_drill/plan_task), `subject`, `target_mistake_id`, `plan_task_id`, `status`(in_progress/completed), `total_count`, `correct_count`, `started_at`, `completed_at` | 一次刻意练习/复习/举一反三会话 |
| **`practice_items`** | `id`, `session_id`, `question_id`, `user_answer_json`, `draft_image_file_id`, `is_correct`(bool), `score`(0-100), `error_step`, `error_type`, `ai_feedback_md`, `time_spent_sec`, `graded_at` | 逐题作答与按步判题明细 |
| **`study_plans`** | `id`, `student_profile_id`, `subject`, `title`, `goal_desc`, `start_date`, `end_date`, `status`(active/completed/archived), `created_at` | 知识点学习计划主表 |
| **`study_plan_tasks`** | `id`, `plan_id`, `day_index`, `scheduled_date`, `knowledge_node_id`, `task_type`(concept/drill/review/summary), `title`, `status`(todo/done/skipped), `completed_at` | 每日微任务，勾选或完成后自动联动今日工作台 |
| **`user_quotas`** | `id`, `platform_user_id`, `daily_ai_limit`, `daily_ai_used`, `reset_date`, `tier`(beta_free/pro), `updated_at` | 阶段 1 防刷限额（保护大模型额度）；阶段 2 平滑扩展为付费权益 |
| **`usage_logs`** | `id`, `platform_user_id`, `student_profile_id`, `action`(snap_explain/extract_mistake/gen_variant/grade/plan), `model_name`, `prompt_tokens`, `completion_tokens`, `latency_ms`, `created_at` | 成本台账 + 合规审计留痕 |

*(注：阶段 2 扩展家长/老师端时，只需新增 `profile_relations(guardian_user_id, student_profile_id, role)` 与 `entitlement_orders(source, amount, ...)`，以上 10 张表零修改。)*

---

## 5. 四大核心业务闭环设计

### 5.1 闭环一：拍照 / 传卷子 → 框选切题 → 启发式讲题 → 自动入错题本
1. **前端框选与压缩**：学生拍照或选卷子图 → 前端交互式框选单题（支持一次框多道题排队）→ 前端 Canvas 压缩至长边 ≤ 1600px、JPEG 0.8（约 200~400KB，保障 Cloudflare 链路上传秒级完成）。
2. **上传与启发式讲题**：图片传至 `agentplatform /api/files/upload` → 创建会话调用 `k12-tutor`（流式 SSE 返回）。
   - 首轮默认输出：**「题目关键条件拆解 + 第一步引导提问」**（不直接给最终答案）；
   - 页面提供快捷按钮：**「给我一点提示」 / 「我看懂了，看完整解析」 / 「继续追问」**；
   - 涉及函数、几何、物理图时，自动渲染 `tool:html_render` 生成的高清 SVG/PNG 图解。
3. **一键入错题本 & 个人库沉淀**：
   - 点击「存入错题本」→ 触发结构化提取（学科、强制映射到 `knowledge_nodes` 标准知识点、错因标签、1 句话避坑总结）→ 写入 `mistakes` 表（初始 `next_review_at = +1 天`）；
   - 后端异步将该错题的「题干摘要 + 错因 + 避坑总结」写入学生在 `agentplatform` 的个人知识库（`documents/from-text`）。

### 5.2 闭环二：举一反三（防 AI 编错题验算链路）
1. 学生在任意错题详情页或讲题结束后点击**「举一反三」**，选择难度档位（同型换数 / 换情境 / 进阶拓展）与题量（默认 2 题）。
2. `k12-drill` 生成标准 JSON 题目；对于数理化计算题，**强制经过独立验算步骤**（Python 表达式/方程校验或独立二次求解比对答案）：
   - 校验通过 → 标记 `verified=true` 入库 `questions` 并展示给学生；
   - 校验不通过 → 自动重试（最多 2 次），仍失败则降级为概念辨析题或提示重新生成，绝不把错答案推给学生。

### 5.3 闭环三：分题型判题与艾宾浩斯刻意练习
- **客观题（单选 / 多选 / 判断 / 简短填空）**：前端直接交互作答，后端确定性比对，**0 延迟秒判、0 Token 消耗**。
- **主观题（计算 / 证明 / 翻译 / 简答）**：支持打字输入或 **iPad/手机拍照上传纸面草稿** → 调用 `k12-drill` 按步批改，返回「正误判定 + 得分 + 出错步骤定位 + 错因归类 + 针对性点评」。
- **艾宾浩斯状态机**（沿用已验证的 `1 / 2 / 4 / 7 / 15 天` 节奏）：
  - 到期复习优先推送**同知识点变式题**（而非只看原题）；
  - **做对**：`review_stage + 1`，`mastery_level` 提升，更新 `next_review_at` 至下一间隔（满 5 阶标记「已攻克」）；
  - **做错**：`review_stage` 回退至 0（次日复查），记录新错因并推荐回看原题避坑笔记。

### 5.4 闭环四：知识点学习计划 & 个人知识库
- **触发方式**：学生可自选目标（如「7 天攻克初中物理欧姆定律」），或点击「根据近期错题一键生成本周计划」。
- **生成与执行**：`k12-planner` 结合学生薄弱知识点与个人知识库笔记，拆出每日 15~30 分钟微任务存入 `study_plan_tasks`；每个任务可直接一键跳转对应知识点讲解或刻意练习，完成后自动更新进度条。

---

## 6. 前端信息架构与跨端体验（Next.js + PWA）

### 6.1 核心页面清单（MVP 仅保留 5 个主导航，极简专注）
| 路由 | 页面名称 | 核心内容 |
| :--- | :--- | :--- |
| `/` | **今日工作台** | 学科/年级切换、大按钮「拍题/传卷子」、今日到期错题复习队列、今日学习计划任务卡、本周学习进度条 |
| `/snap` | **拍题与讲题** | 拍照/选图 → 框选单题裁剪 → 启发式分步讲解流（含 LaTeX & 图解）→ 一键存错题本 / 直接举一反三 |
| `/mistakes` | **错题本** | 按学科 / 知识点树 / 错因 / 掌握度筛选；错题详情页含原图、解析、避坑卡、复习记录、「举一反三」入口 |
| `/practice/[id]` | **刻意练习室** | 沉浸式刷题界面（平板横屏左题右作答），支持客观题秒判、主观题拍照传草稿批改、结算页更新错题熟练度 |
| `/plans` | **学习计划与知识库** | 知识点掌握度概览、AI 生成分天计划、个人笔记/讲义 PDF 上传与沉淀列表 |

### 6.2 跨端适配重点
- **公式与图表**：统一集成 `KaTeX` 渲染行内/块级公式，所有图片与 `html_render` 图解支持双指/点击全屏放大。
- **学习机与平板兼容**：避免激进的新 CSS 特性（如不兼容老 WebView 的容器查询），触控按钮 ≥ 44×44px，支持 PWA「添加到主屏幕」全屏沉浸使用。
- **弱网/CF 链路优化**：拍照前端压缩 + SSE 断线自动提示重试 + 练习作答草稿本地 `localStorage` 暂存防丢失。

---

## 7. 安全、合规与防返工检查清单

- [x] **零返工账号体系**：完全复用 `agentplatform` JWT，`student-api` 仅存 `platform_user_id`。
- [x] **零返工多角色扩展**：全表以 `student_profile_id` 组织，家长/老师端只加关系表。
- [x] **零返工商业化切换**：`user_quotas` + `usage_logs` 阶段 1 用于限额与成本统计，阶段 2 直接挂支付适配器。
- [x] **额度与防刷保护**：邀请码准入（复用 `agentplatform` 现有机制）+ 单用户每日 AI 限额（默认如 30 次/天，后台可调），保护朋友的大模型额度。
- [x] **K12 隐私与合规**：不采集真实姓名、学校、身份证；底层调用已备案大模型 API；产品文案坚持「自主学习工具」定位；所有 AI 输出预留内容安全审核钩子。

---

## 8. MVP 实施里程碑（预计 5 个迭代）

| 里程碑 | 核心交付物 | 验收标准 |
| :--- | :--- | :--- |
| **M0 · 脚手架与账号打通** | 初始化 `student/api`、`student/web`、PostgreSQL 与 Alembic；打通 `agentplatform` 登录/注册/JWT 鉴权；完成学生画像引导页 + 每日限额中间件 | 能用 `agentplatform` 账号登录 `student`，设置学段/年级/学科并落库 |
| **M1 · 拍题框选与启发式讲题** | 前端拍照/选图 + 框选单题 + 压缩上传；部署 `k12-tutor` 插件（含 `html_render` 图解）；流式启发式讲题页（KaTeX + 提示/完整解析/追问） | iPad/手机拍一道含几何图的数学题，框选后 3 秒内出图并流畅流式分步讲题 |
| **M2 · 错题本与课标知识点树** | 导入小初高核心学科新课标一/二级种子树；讲题页一键提取入错题本；错题本多维筛选页；异步同步避坑总结到个人知识库 | 错题自动归类到标准知识点，错题本可筛选查看，个人 KB 可检索到对应避坑卡 |
| **M3 · 举一反三与刻意练习闭环** | 部署 `k12-drill`（含数理化验算校验）；变式题生成与沉浸式刷题室；客观题本地秒判 + 主观题拍照传草稿按步批改；艾宾浩斯复习队列自动推进 | 任选一道错题可生成 2 道靠谱变式题，作答判题后正确更新熟练度与下次复习时间 |
| **M4 · 学习计划与个人知识库** | 部署 `k12-planner`；薄弱知识点诊断与分天微任务计划生成；今日工作台首页聚合（待复习 + 今日计划 + 进度条）；个人讲义 PDF 上传入库 | 首页打开即见今日待复习与学习任务，形成完整每日学习闭环 |
| **M5 · 跨端打磨与内测上线** | 学习机/iPad/手机响应式与 PWA 适配；CF 域名部署配置；全链路 E2E 冒烟测试与用量监控面板 | 真机（iPad + 手机 + PC）跑通全闭环，邀请首批种子学生内测 |

---

## 9. 待评审确认项（Open Questions）

请你审核这份文档后，顺手确认一下这 3 个小问题，确认完我们就直接从 **M0** 开工：

1. **数据库部署方式**：`student-api` 是和 `agentplatform` 共用同一个 PostgreSQL 实例（建独立库 `student_db`），还是单独起一个 PostgreSQL 容器？（共用实例建独立库最省云服务器内存，也完全隔离）
2. **首批预置新课标知识点树的学科范围**：MVP 种子树是否先预置**小初高全科（语/数/英/物/化/生/政/史/地/科学）的一二级标准目录**？（约几百条标准节点，很轻量，全学科一次对齐）
3. **每日限额默认值**：阶段 1 为了保护朋友的模型额度，单学生每日默认上限设为多少合适？（比如默认 30 次 AI 交互/天，管理员可给特定测试账号单独调高）
