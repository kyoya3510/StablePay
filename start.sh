#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo '請安裝含 npm 的 Node.js 22.16 或 24。也可直接開啟 docs/StablePay_Demo.html。' >&2
  exit 1
fi
node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22 || (a===22 && b<13)){console.error('需要 Node.js 22.13 以上');process.exit(1)}"
if [ ! -f node_modules/ganache/package.json ]; then
  npm ci --ignore-scripts --no-audit --no-fund
fi
exec npm start
