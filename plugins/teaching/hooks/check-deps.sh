#!/usr/bin/env bash
# SessionStart: report, loudly, any command this plugin's hooks need that is missing.
# The list lives in hooks/requires (one command per line), shared with scripts/install.sh.
# Without this check a missing jq makes every other hook exit early, unseen (CODING_STANDARDS GEN-1).
# Written without jq on purpose: it must work when jq is the missing command.

dir=$(cd "$(dirname "$0")" && pwd)
missing=()
while IFS= read -r cmd; do
  [[ -z $cmd || $cmd == \#* ]] && continue
  command -v "$cmd" >/dev/null || missing+=("$cmd")
done <"$dir/requires"

((${#missing[@]})) || exit 0

msg="teaching plugin: missing ${missing[*]}, so its hooks are off (no pedagogy reminders, no plan-file checks). Install it (e.g. sudo apt install ${missing[*]})."
printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s If the user is learning with teach, load teaching:pedagogy yourself and run every workflow step with a plan file."}}\n' "$msg" "$msg"
