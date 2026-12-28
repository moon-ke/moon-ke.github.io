#!/usr/bin/env bash
# 发布到 GitHub Pages（账号 moon-ke）
#
#   ./deploy.sh                # 推到 moon-ke/k12-zhishitupu
#   REPO=别的仓库名 ./deploy.sh
#   OWNER=别的账号 ./deploy.sh
#
# 首次推送前需要在 GitHub 上先建好空仓库（不要勾选 README/.gitignore）。
set -euo pipefail

cd "$(dirname "$0")"

OWNER="${OWNER:-moon-ke}"
REPO="${REPO:-k12-zhishitupu}"
BRANCH="${BRANCH:-main}"

if [ ! -f index.html ]; then
  echo "✗ 当前目录没有 index.html，请在站点根目录运行本脚本" >&2
  exit 1
fi
if [ ! -f data/meta.json ]; then
  echo "✗ 缺少 data/meta.json，先跑 python3 tools/build_data.py --src <上游仓库>" >&2
  exit 1
fi

if [ ! -d .git ]; then
  echo "→ 初始化 git 仓库"
  git init -b "$BRANCH"
fi

git add -A
if git diff --cached --quiet; then
  echo "→ 没有新的改动"
else
  git -c user.name="${GIT_NAME:-$OWNER}" -c user.email="${GIT_EMAIL:-$OWNER@users.noreply.github.com}" \
      commit -m "更新知识图谱站 $(date '+%Y-%m-%d %H:%M')"
fi

git branch -M "$BRANCH"

if git remote | grep -qx origin; then
  git remote set-url origin "git@github.com:$OWNER/$REPO.git"
else
  git remote add origin "git@github.com:$OWNER/$REPO.git"
fi

echo "→ 推送到 git@github.com:$OWNER/$REPO.git ($BRANCH)"
git push -u origin "$BRANCH"

echo
echo "✓ 推送完成。接下来："
echo "  1. 打开 https://github.com/$OWNER/$REPO/settings/pages"
echo "  2. Source 选 “Deploy from a branch” → 分支 $BRANCH / 目录 / (root) → Save"
echo "  3. 等 1 分钟，访问 https://$OWNER.github.io/$REPO/"
echo "     （已绑自定义域名则是 https://你的域名/$REPO/）"
