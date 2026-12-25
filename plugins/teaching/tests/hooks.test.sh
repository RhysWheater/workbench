#!/usr/bin/env bash
# Tests for the Claude Code hooks in ../hooks (CODING_STANDARDS HOOK-1): every branch,
# fed recorded event JSON, against a throwaway teach workspace. Needs jq.
# SC2016: single-quoted `$c`/`$f` here are jq variables, not shell ones.
# shellcheck disable=SC2016
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
hooks=$here/../hooks
command -v jq >/dev/null || { echo "FAIL: tests need jq on PATH" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ws=$tmp/proj/learn
mkdir -p "$ws/lessons" "$tmp/empty"
touch "$ws/MISSION.md" "$ws/lessons/0001-a.html"
lesson=$ws/lessons/0001-a.html
plan=$ws/lessons/0001-a.plan.md

# PATH holding only what the hooks need besides jq, to test the jq-missing branches.
nojq=$tmp/nojq
mkdir -p "$nojq"
for c in bash env cat grep sed awk dirname; do ln -s "$(command -v "$c")" "$nojq/$c"; done

fails=0 passes=0
expect() {   # expect <name> <haystack> <grep-pattern | "">
  local name=$1 out=$2 pat=$3
  if [[ -z $pat && -z $out ]] || [[ -n $pat ]] && grep -qF -- "$pat" <<<"$out"; then
    passes=$((passes + 1))
  else
    fails=$((fails + 1))
    printf 'FAIL: %s\n  expected: %s\n  got: %s\n' "$name" "${pat:-<no output>}" "${out:-<no output>}" >&2
  fi
}
run() { local script=$1; shift; jq -n "$@" | "$hooks/$script" 2>/dev/null; }
run_nojq() { printf '%s' "$2" | env PATH="$nojq" bash "$hooks/$1" 2>&1; }

# --- load-pedagogy.sh ---
expect "typed /teach-me injects load reminder" \
  "$(run load-pedagogy.sh '{hook_event_name:"UserPromptSubmit",prompt:"/teaching:teach-me x",cwd:"/"}')" \
  "Invoke the teaching:pedagogy skill"
expect "teach-me Skill call injects load reminder" \
  "$(run load-pedagogy.sh '{hook_event_name:"PostToolUse",tool_input:{skill:"teach-me"}}')" \
  "Invoke the teaching:pedagogy skill"
expect "other Skill call is silent" \
  "$(run load-pedagogy.sh '{hook_event_name:"PostToolUse",tool_input:{skill:"grilling"}}')" ""
expect "upstream /teach is left alone" \
  "$(run load-pedagogy.sh '{hook_event_name:"UserPromptSubmit",prompt:"/mattpocock-skills:teach x",cwd:"/"}')" ""
expect "upstream teach Skill call is left alone" \
  "$(run load-pedagogy.sh '{hook_event_name:"PostToolUse",tool_input:{skill:"mattpocock-skills:teach"}}')" ""
expect "prompt in workspace subfolder injects workflow reminder" \
  "$(run load-pedagogy.sh --arg c "$tmp/proj" '{hook_event_name:"UserPromptSubmit",prompt:"4/4",cwd:$c}')" \
  "teach-me workspace active"
expect "prompt in workspace root injects workflow reminder" \
  "$(run load-pedagogy.sh --arg c "$ws" '{hook_event_name:"UserPromptSubmit",prompt:"4/4",cwd:$c}')" \
  "teach-me workspace active"
expect "prompt outside workspace is silent" \
  "$(run load-pedagogy.sh --arg c "$tmp/empty" '{hook_event_name:"UserPromptSubmit",prompt:"hi",cwd:$c}')" ""
expect "no jq, teach-me prompt: says hooks are off" \
  "$(run_nojq load-pedagogy.sh '{"prompt":"/teach-me x"}')" "jq is not installed"
expect "no jq, unrelated prompt is silent" \
  "$(run_nojq load-pedagogy.sh '{"prompt":"hi"}')" ""

# --- check-plan.sh ---
write() { run check-plan.sh --arg f "$1" '{hook_event_name:"PostToolUse",tool_input:{file_path:$f}}'; }
stop() { run check-plan.sh --arg c "$tmp/proj" --argjson a "${1:-false}" '{hook_event_name:"Stop",cwd:$c,stop_hook_active:$a}'; }

expect "write lesson without plan flags it" "$(write "$lesson")" "no plan file"
expect "write lesson without plan blocks" "$(write "$lesson" | jq -r .decision)" "block"
expect "write outside lessons/ is silent" "$(write "$tmp/proj/README.md")" ""
expect "stop with gap blocks" "$(stop | jq -r .decision)" "block"
expect "stop names the lesson" "$(stop)" "0001-a.html"
expect "stop already active is silent (no loop)" "$(stop true)" ""
printf '## Rubric\n\n## Other\nx\n' >"$plan"
expect "empty Rubric section flagged" "$(write "$lesson")" 'empty `## Rubric`'
expect "write of the plan file itself is silent" "$(write "$plan")" ""
printf '## References read\n## Rubric\n1. pass\n## Other\n' >"$plan"
expect "filled plan: write is silent" "$(write "$lesson")" ""
expect "filled plan: stop is silent" "$(stop)" ""
expect "no jq: check-plan reports on stderr" \
  "$(run_nojq check-plan.sh '{"hook_event_name":"Stop"}')" "jq is not installed"

# --- check-deps.sh ---
expect "deps present: silent" "$(echo '{}' | "$hooks/check-deps.sh")" ""
expect "no jq: systemMessage for user" "$(run_nojq check-deps.sh '{}')" '"systemMessage":"teaching plugin: missing jq'
expect "no jq: output is valid JSON" "$(run_nojq check-deps.sh '{}' | jq -r .hookSpecificOutput.hookEventName)" "SessionStart"

nonode=$tmp/nonode
mkdir -p "$nonode"
for c in bash dirname jq; do ln -s "$(command -v "$c")" "$nonode/$c"; done
out=$(echo '{}' | env PATH="$nonode" bash "$hooks/check-deps.sh")
expect "no node: names the lesson server" "$(jq -r .systemMessage <<<"$out")" "lesson server cannot run"
expect "no node: does not claim hooks are off" "$(grep -F 'hooks are off' <<<"$out")" ""

echo "hooks.test.sh: $passes passed, $fails failed"
((fails == 0))
