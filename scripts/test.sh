#!/usr/bin/env bash
# Runs every plugin's tests (plugins/*/tests/run.sh), the install script's tests
# (scripts/tests), shellcheck over all shell scripts, and a quoting check over hooks.json.
# This is the command CI runs; run it locally before pushing.
set -uo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
fails=0

if command -v shellcheck >/dev/null; then
  shopt -s nullglob
  scripts=("$root"/scripts/*.sh "$root"/plugins/*/hooks/*.sh "$root"/plugins/*/tests/*.sh)
  ((${#scripts[@]})) && { shellcheck "${scripts[@]}" || fails=$((fails + 1)); }
else
  echo "FAIL: shellcheck not installed" >&2
  fails=$((fails + 1))
fi

# An unquoted ${CLAUDE_PLUGIN_ROOT} splits when the install path holds a space, and the hook fails.
for f in "$root"/plugins/*/hooks/hooks.json; do
  # shellcheck disable=SC2016
  if ! bad=$(jq -r '.hooks[][].hooks[].command // empty | select(gsub("\"[^\"]*\""; "") | contains("${CLAUDE_PLUGIN_ROOT}"))' "$f"); then
    echo "FAIL: cannot read $f" >&2
    fails=$((fails + 1))
  elif [[ -n $bad ]]; then
    printf 'FAIL: unquoted ${CLAUDE_PLUGIN_ROOT} in %s:\n%s\n' "${f#"$root"/}" "$bad" >&2
    fails=$((fails + 1))
  fi
done

echo "==> scripts/tests"
node --test "$root"/scripts/tests/*.test.mjs || fails=$((fails + 1))

for run in "$root"/plugins/*/tests/run.sh; do
  echo "==> ${run#"$root"/}"
  bash "$run" || fails=$((fails + 1))
done

((fails == 0)) || { echo "$fails check(s) failed" >&2; exit 1; }
echo "all checks passed"
