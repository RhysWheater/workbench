#!/usr/bin/env bash
# Guardrail for the pedagogy workflow: every lesson needs a plan file beside it
# (<lesson>.plan.md) whose `## Rubric` section is filled (pedagogy SKILL.md, "Plan file").
# PostToolUse(Write|Edit|MultiEdit): checks the lesson just written; feeds the gap back to the agent.
# Stop: checks every lesson in the teach workspace; blocks the stop once (stop_hook_active guard).
# Silent for files outside a `lessons/` folder. Needs jq.

# Without jq every check here is off. check-deps.sh reports that to the user and agent
# at SessionStart; stderr here adds a trace in the hook log.
if ! command -v jq >/dev/null; then
  echo "teaching plugin: jq is not installed, so plan-file checks are off. Install jq (e.g. sudo apt install jq)." >&2
  exit 0
fi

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

msg="Run the missing pedagogy workflow steps (teaching:pedagogy SKILL.md, \"Plan file\" and step 7), then fill the plan file:"

case "$event" in
  PostToolUse)
    file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
    is_lesson "$file" || exit 0
    problems=$(check "$file")
    [[ -z $problems ]] && exit 0
    jq -n --arg r "$msg"$'\n'"$problems" '{decision: "block", reason: $r}' ;;
  Stop)
    [[ $(jq -r '.stop_hook_active // false' <<<"$input") == true ]] && exit 0
    cwd=$(jq -r '.cwd // empty' <<<"$input")
    problems=""
    for dir in "$cwd"/lessons "$cwd"/*/lessons; do
      [[ -d $dir && -f $dir/../MISSION.md ]] || continue
      for f in "$dir"/*; do
        [[ -f $f ]] && is_lesson "$f" && problems+=$(check "$f")$'\n'
      done
    done
    problems=$(sed '/^$/d' <<<"$problems")
    [[ -z $problems ]] && exit 0
    jq -n --arg r "$msg"$'\n'"$problems" '{decision: "block", reason: $r}' ;;
esac
exit 0
