#!/bin/bash
# 知行学伴云端一键巡检与监控分析脚本
# 用法：bash scripts/ops_watch.sh

set -euo pipefail

HOST="${DEPLOY_HOST:?请先设置环境变量 DEPLOY_HOST，例如：DEPLOY_HOST=ubuntu@your-server bash scripts/ops_watch.sh}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/agentplatform.pem}"

echo "=== 1. 云端业务活跃度 / LLM 延迟 / 异常监控 (/api/ops/summary) ==="
ssh -i "$KEY" "$HOST" 'curl -sf http://127.0.0.1:8100/api/ops/summary | python3 -m json.tool'

echo ""
echo "=== 2. 容器运行状态 ==="
ssh -i "$KEY" "$HOST" 'sudo docker ps --format "table {{.Names}}\t{{.Status}}" | grep -E "NAMES|student|agentplatform"'

echo ""
echo "=== 3. student-api 最近异常/慢请求日志 (最近 30 分钟) ==="
ssh -i "$KEY" "$HOST" 'sudo docker logs --since 30m student-student-api-1 2>&1 | grep -iE "ERROR|WARNING|Traceback|Exception|500|502|503" | tail -n 30 || true'
