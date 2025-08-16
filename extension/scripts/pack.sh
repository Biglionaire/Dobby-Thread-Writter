#!/usr/bin/env bash
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Load .env di repo root
if [ -f "$ROOT/../.env" ]; then
  # shellcheck disable=SC2046
  export $(grep -E '^[A-Z0-9_]+=' "$ROOT/../.env" | xargs)
fi

mkdir -p src dist
cat > src/config.js <<EOF
export const FIREWORKS_DEFAULT_KEY = ${FIREWORKS_DEFAULT_KEY:+"'${FIREWORKS_DEFAULT_KEY}'" || "''"};
export const TW_BACKEND_URL = ${TW_BACKEND_URL:+"'${TW_BACKEND_URL}'" || "''"};
EOF

echo "Generated src/config.js"

ZIP=dist/dobby-thread-writer.zip
rm -f "$ZIP"
zip -r "$ZIP" . \
  -x "dist/*" \
  -x ".git/*" \
  -x "node_modules/*" \
  -x "**/.git*" \
  -x "**/.DS_Store" \
  -x "**/.idea/*" \
  -x "**/.vscode/*" \
  -x "scripts/*" 

echo "Built $ZIP"