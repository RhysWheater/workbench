#!/usr/bin/env bash
# Guardrail for the pedagogy workflow: every lesson needs a plan file beside it
# (<lesson>.plan.md) whose `## Rubric` section is filled (pedagogy SKILL.md, "Plan file").
# PostToolUse(Write|Edit|MultiEdit): checks the lesson just written; feeds the gap back to the agent.
#   Also flags the first lesson of a workspace that is not learn/<topic>/ (teach-me SKILL.md,
#   "Pick the workspace"). Later lessons pass, so workspaces that already live elsewhere stay usable.
# Stop: checks the lessons this session changed; blocks the stop once (stop_hook_active guard).
# Silent for files outside a `lessons/` folder. Needs jq.

# Without jq every check here is off. check-deps.sh reports that to the user and agent
# at SessionStart; stderr here adds a trace in the hook log.
if ! command -v jq >/dev/null; then
  echo "teaching plugin: jq is not installed, so plan-file checks are off. Install jq (e.g. sudo apt install jq)." >&2
  exit 0
fi

# shellcheck source-path=SCRIPTDIR source=workspaces.sh
source "$(dirname "${BASH_SOURCE[0]}")/workspaces.sh"

input=$(cat)
event=$(jq -r '.hook_event_name // empty' <<<"$input")

# Prints a problem line for a lesson file, or nothing if its plan file is complete.
check() {
  local lesson=$1 plan="${1%.*}.plan.md"
  if [[ ! -f $plan ]]; then
    echo "- $lesson: no plan file ($plan)"
  elif ! awk '/^## Rubric/{r=1;next} /^## /{r=0} r && NF{found=1} END{exit !found}' "$plan"; then
    echo "- $lesson: plan file has an empty \`## Rubric\` section"
  fi
}

is_lesson() { [[ $1 == */lessons/* && $1 != *.plan.md ]]; }

# Prints a problem line if this is the first lesson of a workspace outside learn/<topic>/.
check_place() {
  local lesson=$1 ws=${1%/lessons/*} f
  [[ -f $ws/MISSION.md && $ws != */learn/* ]] || return 0
  for f in "$ws"/lessons/*; do
    [[ $f != "$lesson" && -f $f ]] && is_lesson "$f" && return 0
  done
  echo "- $ws: new workspace is not learn/<topic>/. Move it there, unless the user chose this location."
}

# Creates a file as old as the session's first transcript entry, and prints its path.
# Fails if the transcript cannot give that time.
session_start_file() {
  local ts ref
  ts=$(grep -o -m1 '"timestamp":"[^"]*"' "$1" 2>/dev/null | head -n1 | cut -d'"' -f4)
  [[ -n $ts ]] || return 1
  ref=$(mktemp) || return 1
  touch -d "$ts" "$ref" 2>/dev/null || { rm -f "$ref"; return 1; }
  echo "$ref"
}

msg="Run the missing pedagogy workflow steps (teaching:pedagogy SKILL.md, \"Plan file\" and step 7), then fill the plan file:"

case "$event" in
  PostToolUse)
    file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
    is_lesson "$file" || exit 0
    problems=$(check "$file")
    reason=$(check_place "$file")
    [[ -n $problems ]] && reason+=${reason:+$'\n'}$msg$'\n'$problems
    [[ -z $reason ]] && exit 0
    jq -n --arg r "$reason" '{decision: "block", reason: $r}' ;;
  Stop)
    [[ $(jq -r '.stop_hook_active // false' <<<"$input") == true ]] && exit 0
    cwd=$(jq -r '.cwd // empty' <<<"$input")
    transcript=$(jq -r '.transcript_path // empty' <<<"$input")
    # Changed by this session: modified since it began, and named in its transcript. The first test
    # skips old lessons it only read; the second skips lessons another open session is writing.
    # Without a usable transcript, check every lesson and say why.
    note=""
    start=$(session_start_file "$transcript") ||
      note=$'\n'"(Could not read this session's start time from its transcript, so every lesson was checked. Leave lessons you did not change.)"
    problems=""
    while IFS= read -r ws; do
      for f in "$ws"/lessons/*; do
        if [[ ! -f $f ]] || ! is_lesson "$f"; then continue; fi
        if [[ -n $start ]]; then
          [[ $f -ot $start ]] && continue
          grep -qF -- "${f##*/}" "$transcript" || continue
        fi
        problems+=$(check "$f")$'\n'
      done
    done < <(teach_workspaces "$cwd")
    [[ -n $start ]] && rm -f "$start"
    problems=$(sed '/^$/d' <<<"$problems")
    [[ -z $problems ]] && exit 0
    problems+=$note
    jq -n --arg r "$msg"$'\n'"$problems" '{decision: "block", reason: $r}' ;;
esac
exit 0
