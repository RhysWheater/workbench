#!/usr/bin/env bash
# SessionStart: report, loudly, any command this plugin needs that is missing.
# The list lives in hooks/requires (one command per line), shared with scripts/install.sh.
# Without this check nothing explains why every other hook fails (CODING_STANDARDS GEN-1).
# A shell script on purpose: it must work when node is the missing command.

dir=$(cd "$(dirname "$0")" && pwd)
missing=()
while IFS= read -r cmd; do
  [[ -z $cmd || $cmd == \#* ]] && continue
  command -v "$cmd" >/dev/null || missing+=("$cmd")
done <"$dir/requires"

((${#missing[@]})) || exit 0

effects=""
for cmd in "${missing[@]}"; do
  case "$cmd" in
    node) effects+=" Without node its hooks are off (no pedagogy reminders, no plan-file checks) and the lesson server cannot run, so lessons can only copy answers for pasting: install Node.js (https://nodejs.org)." ;;
    *) effects+=" Install $cmd." ;;
  esac
done
msg="teaching plugin: missing ${missing[*]}.$effects"
printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s If the user is learning with teach-me, load teaching:pedagogy yourself and run every workflow step with a plan file."}}\n' "$msg" "$msg"
