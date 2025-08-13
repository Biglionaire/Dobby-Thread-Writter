#!/usr/bin/env bash
set -e
mkdir -p dist
cd "$(dirname "$0")/.."
ZIP=dist/dobby-thread-writer.zip
rm -f "$ZIP"
zip -r "$ZIP" . \
  -x "dist/*" \
  -x ".git/*" \
  -x "node_modules/*" \
  -x "**/.git*" \
  -x "**/.DS_Store" \
  -x "**/.idea/*" \
  -x "**/.vscode/*"
echo "Built $ZIP"
