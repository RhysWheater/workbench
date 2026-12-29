#!/usr/bin/env bash
# Runs every teaching plugin test: Claude Code hooks, teach-me's lesson server and page, then a
# typecheck + tests of the OpenCode and omp hooks. Needs node; run `npm install` in plugins/teaching first.
set -euo pipefail
cd "$(dirname "$0")/.."

[[ -d node_modules ]] || { echo "FAIL: run 'npm install' in plugins/teaching first" >&2; exit 1; }

node --test tests/hooks.test.mjs tests/lessons.test.mjs tests/lesson-page.test.mjs
rm -rf .test-out
npx tsc
node --test tests/harness-hooks.test.mjs
