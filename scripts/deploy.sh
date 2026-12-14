#!/usr/bin/env bash
#
# 康迹 · 一键部署脚本
#
# 做四件事：构建 → 上传前端 → 上传后端并重启 → 线上验证
#
# 用法：
#   ./scripts/deploy.sh              # 全量（前端 + 后端）
#   ./scripts/deploy.sh --web-only   # 只更新前端（不重启后端）
#
# 前置条件：
#   - 本机能免密 ssh 到服务器（当前网络需放行 22 端口；公司网不通用手机热点）
#   - 请先按你的服务器情况设置下面的环境变量（或编辑对应变量）
#
# 服务器布局：
#   前端  /var/www/kangji/          ← Nginx 静态根目录
#   后端  /opt/kangji/server/       ← pm2 进程 kangji-sync，监听 127.0.0.1:8787
#
set -euo pipefail

# 部署目标通过环境变量注入，避免把真实 IP / 域名写进公开仓库。
# 用法示例：KANGJI_REMOTE_HOST=1.2.3.4 KANGJI_DOMAIN=health.example.com ./scripts/deploy.sh
REMOTE_USER="${KANGJI_REMOTE_USER:-ubuntu}"
REMOTE_HOST="${KANGJI_REMOTE_HOST:-<YOUR_SERVER_IP>}"
DOMAIN="${KANGJI_DOMAIN:-your-domain.com}"
WEB_DIR="${KANGJI_WEB_DIR:-/var/www/kangji}"
SERVER_DIR="${KANGJI_SERVER_DIR:-/opt/kangji/server}"
PM2_NAME="${KANGJI_PM2_NAME:-kangji-sync}"

WEB_ONLY=false
[[ "${1:-}" == "--web-only" ]] && WEB_ONLY=true

cd "$(dirname "$0")/.."
SSH_OPTS="-o StrictHostKeyChecking=no -o ConnectTimeout=10"
SSH="ssh ${SSH_OPTS} ${REMOTE_USER}@${REMOTE_HOST}"

echo "==> [1/4] 构建"
npm run build

echo "==> [2/4] 上传前端 → ${WEB_DIR}"
rsync -az --delete -e "ssh -o StrictHostKeyChecking=no -o ConnectTimeout=10" dist/ "${REMOTE_USER}@${REMOTE_HOST}:${WEB_DIR}/"

if [[ "${WEB_ONLY}" == false ]]; then
  echo "==> [3/4] 上传后端 → ${SERVER_DIR} 并重启 pm2"
  rsync -az -e "ssh -o StrictHostKeyChecking=no -o ConnectTimeout=10" \
    server/index.mjs "${REMOTE_USER}@${REMOTE_HOST}:${SERVER_DIR}/index.mjs"
  # env.sh（服务器上维护，不进 git）里放 KANGJI_AI_KEY 等私密环境变量，重启时注入
  ${SSH} "cd ${SERVER_DIR} && source ./env.sh 2>/dev/null || true; pm2 restart ${PM2_NAME} --update-env >/dev/null && pm2 save >/dev/null && echo '   pm2 已重启'"
else
  echo "==> [3/4] 跳过后端（--web-only）"
fi

echo "==> [4/4] 线上验证"
# pm2 刚重启时后端可能短暂不可用，最多重试 5 次（每次间隔 2s）
api_ok=false
body=""
for i in 1 2 3 4 5; do
  sleep 2
  body=$(curl -s --max-time 15 "https://${DOMAIN}/api/health" || true)
  if [[ "${body}" == *'"ok":true'* ]]; then api_ok=true; break; fi
done
# 首页已拆包（约 200KB gzip），用 HEAD 只取状态码更稳妥，也避免慢网络下下载整页超时
code=$(curl -sI -o /dev/null -w "%{http_code}" --max-time 30 "https://${DOMAIN}/" || true)
echo "   首页 HTTP ${code}"
echo "   接口 ${body}"

if [[ "${code}" != "200" || "${api_ok}" != true ]]; then
  echo "✗ 验证失败：首页 ${code:-无响应}，接口 ${body:-无响应}" >&2
  exit 1
fi
echo "✓ 部署完成：https://${DOMAIN}"
