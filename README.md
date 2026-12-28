# 知行学伴 · 学生自主学习工作台 (Student Workbench)

面向全国小初高（K12）全学科的 AI 自主学习与刻意练习工作台，基于 `agentplatform` 统一账号与 AI 底座构建。

## 文档与原型
- 架构与 MVP 设计：[docs/architecture-mvp.md](docs/architecture-mvp.md)
- 多学科差异化产品与数据模型设计：[docs/multi-subject-design.md](docs/multi-subject-design.md)
- 高保真可点击原型：[docs/prototype.html](docs/prototype.html)
- 交互规范：[docs/ui-interaction-spec.md](docs/ui-interaction-spec.md)

## 本地快速启动

前提：`agentplatform` 及其 PostgreSQL (`student_db`) 正在运行（默认 `http://localhost:8000`）。

### 1. 启动后端 (`student-api` · 端口 8100)
```bash
cd api
uv sync
uv run uvicorn app.main:app --reload --port 8100
```

### 2. 启动前端 (`student-web` · 端口 3100)
```bash
cd web
npm install
npm run dev
```

### 3. 部署 K12 能力插件到 `agentplatform`（可选，未部署也可自动降级运行）
```bash
agentplatform deploy ./plugins/k12-tutor --target http://localhost:8000
agentplatform deploy ./plugins/k12-drill --target http://localhost:8000
agentplatform deploy ./plugins/k12-planner --target http://localhost:8000
```

## 云端一键部署（AWS + Docker Compose）
```bash
bash deploy/deploy-cloud.sh
```

打开 [http://localhost:3100](http://localhost:3100)，使用 `agentplatform` 账号登录即可进入学生工作台。
