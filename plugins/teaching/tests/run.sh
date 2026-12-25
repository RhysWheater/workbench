#!/usr/bin/env bash
# Runs every teaching plugin test: shell hooks, teach-me's lesson server and page, then a
# typecheck + tests of the OpenCode and omp hooks. Needs jq and node; run `npm install` in plugins/teaching first.
set -euo pipefail
cd "$(dirname "$0")/.."

[[ -d node_modules ]] || { echo "FAIL: run 'npm install' in plugins/teaching first" >&2; exit 1; }

bash tests/hooks.test.sh
node --test tests/lessons.test.mjs tests/lesson-page.test.mjs
rm -rf .test-out
npx tsc
node --test tests/harness-hooks.test.mjs
