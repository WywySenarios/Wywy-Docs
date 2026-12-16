#!/bin/bash
set -euo pipefail

REPO_ROOT="$(readlink -f "$(dirname "${BASH_SOURCE[0]}")/../..")"
cd "$REPO_ROOT"

if [ ! -d "obsidian-plugin/node_modules" ]; then
	echo "==> npm --prefix obsidian-plugin ci"
	npm --prefix obsidian-plugin ci
fi

status=0

echo "==> npm --prefix obsidian-plugin run typecheck"
npm --prefix obsidian-plugin run typecheck || status=1

echo "==> npm --prefix obsidian-plugin run format:check"
npm --prefix obsidian-plugin run format:check || status=1

echo "==> npm --prefix obsidian-plugin test"
npm --prefix obsidian-plugin test || status=1

echo "==> npm --prefix obsidian-plugin run build"
npm --prefix obsidian-plugin run build || status=1

if [ ! -f ".obsidian/plugins/wywy-docs/main.js" ]; then
	echo "==> Missing .obsidian/plugins/wywy-docs/main.js"
	status=1
fi

if [ ! -f ".obsidian/plugins/wywy-docs/manifest.json" ]; then
	echo "==> Missing .obsidian/plugins/wywy-docs/manifest.json"
	status=1
fi

exit "$status"
