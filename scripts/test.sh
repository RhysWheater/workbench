#!/usr/bin/env bash
# Runs every plugin's tests (plugins/*/tests/run.sh) and shellcheck over hook scripts.
# This is the command CI runs; run it locally before pushing.
set -uo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
fails=0

if command -v shellcheck >/dev/null; then
  shopt -s nullglob
  scripts=("$root"/plugins/*/hooks/*.sh "$root"/plugins/*/tests/*.sh)
  ((${#scripts[@]})) && { shellcheck "${scripts[@]}" || fails=$((fails + 1)); }
else
  echo "FAIL: shellcheck not installed" >&2
  fails=$((fails + 1))
fi

for run in "$root"/plugins/*/tests/run.sh; do
  echo "==> ${run#"$root"/}"
  bash "$run" || fails=$((fails + 1))
done

((fails == 0)) || { echo "$fails check(s) failed" >&2; exit 1; }
echo "all checks passed"
