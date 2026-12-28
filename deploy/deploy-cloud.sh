#!/bin/bash
# Student Workbench 云端一键部署脚本
# 用法：bash deploy/deploy-cloud.sh

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${DEPLOY_HOST:?请先设置环境变量 DEPLOY_HOST，例如：DEPLOY_HOST=ubuntu@your-server bash deploy/deploy-cloud.sh}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/agentplatform.pem}"
TAR_FILE="/tmp/student-deploy.tar.gz"

echo "▶ [1/5] 打包项目源码（排除依赖与本地产物）"
COPYFILE_DISABLE=1 tar \
  --exclude='.git' \
  --exclude='api/.venv' \
  --exclude='api/__pycache__' \
  --exclude='api/.pytest_cache' \
  --exclude='api/.ruff_cache' \
  --exclude='api/*.db' \
  --exclude='api/.env' \
  --exclude='web/node_modules' \
  --exclude='web/.next' \
  --exclude='scripts/*.local.*' \
  -czf "$TAR_FILE" -C "$ROOT" .

echo "▶ [2/5] 上传到云服务器 $HOST"
scp -q -i "$KEY" "$TAR_FILE" "$HOST:/home/ubuntu/student-deploy.tar.gz"

echo "▶ [3/5] 远端解包并确保 student_db 就绪"
ssh -i "$KEY" "$HOST" '
  set -e
  mkdir -p /home/ubuntu/student
  rm -rf /home/ubuntu/student/api /home/ubuntu/student/web /home/ubuntu/student/plugins /home/ubuntu/student/docs
  tar --overwrite -xzf /home/ubuntu/student-deploy.tar.gz -C /home/ubuntu/student
  if [ -f /home/ubuntu/.student.deploy.env ]; then
    cp /home/ubuntu/.student.deploy.env /home/ubuntu/student/.deploy.env
  fi
  sudo docker exec agentplatform-pg-1 psql -U agentplatform -d postgres -tc "SELECT 1 FROM pg_database WHERE datname = '\''student_db'\''" | grep -q 1 \
    || sudo docker exec agentplatform-pg-1 psql -U agentplatform -d postgres -c "CREATE DATABASE student_db;"
'

echo "▶ [4/5] 构建并启动 student-api / student-web 容器"
ssh -i "$KEY" "$HOST" '
  set -e
  cd /home/ubuntu/student
  sudo docker compose up -d --build
  sudo docker exec student-student-api-1 .venv/bin/alembic upgrade head
  sudo docker image prune -f >/dev/null 2>&1 || true
'

echo "▶ [5/5] 云端本地健康探针"
ssh -i "$KEY" "$HOST" '
  set -e
  sleep 5
  curl -sf http://127.0.0.1:8100/api/health
  echo ""
  curl -sf -o /dev/null http://127.0.0.1:3100/login
  echo "✅ 云端 student-api (8100) 与 student-web (3100) 均健康运行！"
'
