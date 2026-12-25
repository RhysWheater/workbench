#!/usr/bin/env bash
# Inject a reminder to load teaching:pedagogy whenever the `teach-me` skill starts,
# and keep the workflow in view on every later turn inside a teach workspace.
# PostToolUse(Skill): fires when teach-me loads via the Skill tool.
# UserPromptSubmit: fires when the user types /teach-me (or /<plugin>:teach-me), and on
#   any prompt whose cwd (or a direct subfolder of it) is a teach workspace:
#   a folder holding MISSION.md and lessons/.
# Silent (no tokens) for everything else.

# Without jq every check here is off; say so instead of failing silently.
# Speaks only when the raw event mentions teach-me, so other sessions stay silent.
input=$(cat)
if ! command -v jq >/dev/null; then
  grep -q 'teach-me' <<<"$input" &&
    echo "teaching plugin: jq is not installed, so pedagogy hooks are off. Load teaching:pedagogy yourself, run every workflow step with a plan file, and tell the user to install jq (e.g. sudo apt install jq)."
  exit 0
fi
event=$(jq -r '.hook_event_name // empty' <<<"$input")

start="teach-me skill active. Invoke the teaching:pedagogy skill now (if not already loaded) and apply it to all lesson content; teach-me owns workspace/format, pedagogy owns what goes inside."
ongoing="teach-me workspace active. For any lesson you write or change this turn: teaching:pedagogy loaded, all 7 workflow steps run, plan file (<lesson>.plan.md) filled. Short lessons, full process."

in_workspace() {
  local cwd d
  cwd=$(jq -r '.cwd // empty' <<<"$input")
  [[ -n $cwd ]] || return 1
  for d in "$cwd" "$cwd"/*/; do
    [[ -f $d/MISSION.md && -d $d/lessons ]] && return 0
  done
  return 1
}

case "$event" in
  PostToolUse)
    jq -e '.tool_input.skill // "" | test("(^|:)teach-me$")' <<<"$input" >/dev/null || exit 0
    text=$start ;;
  UserPromptSubmit)
    if jq -e '.prompt // "" | test("^\\s*/([A-Za-z0-9_-]+:)?teach-me(\\s|$)")' <<<"$input" >/dev/null; then
      text=$start
    elif in_workspace; then
      text=$ongoing
    else
      exit 0
    fi ;;
  *) exit 0 ;;
esac

jq -n --arg e "$event" --arg t "$text" '{hookSpecificOutput: {hookEventName: $e, additionalContext: $t}}'
