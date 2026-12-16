#!/usr/bin/env bash
# Install this repo's Plugins on non-Claude Harnesses (see docs/adr/0002).
# Claude Code users: use the marketplace instead (see README).
#
# Usage:
#   scripts/install.sh [options] [plugin...]
#
# Options:
#   -a, --agent <id>   Target agent (repeatable; skills CLI ids, e.g. opencode,
#                      codex, cursor). Default: agents the skills CLI detects.
#   --project          Install skills into the current project, not globally.
#   --dev              Install skills from this checkout instead of GitHub.
#   --update           Update installed skills (no plugin args needed).
#   --uninstall        Remove the named plugins (dependencies are kept).
#   -h, --help         Show this help.
#
# With no plugin names, asks which plugins to install.
# Skills go through the Vercel `skills` CLI (telemetry disabled); Companion
# Hooks are OpenCode plugins installed with `opencode plugin add`.

set -euo pipefail

REPO="RhysWheater/workbench"
BRANCH="main"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export DISABLE_TELEMETRY=1

agents=() plugins=() scope=(-g) dev=0 action=install

usage() { sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; }
die() { echo "error: $*" >&2; exit 1; }

while (($#)); do
  case "$1" in
    -a|--agent) agents+=("${2:?--agent needs a value}"); shift ;;
    --project) scope=() ;;
    --dev) dev=1 ;;
    --update) action=update ;;
    --uninstall) action=uninstall ;;
    -h|--help) usage; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) plugins+=("$1") ;;
  esac
  shift
done

command -v node >/dev/null || die "node not found; the skills CLI needs Node >= 22.20"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=20)?0:1)' \
  || die "Node $(node -v) is too old; the skills CLI needs >= 22.20"
command -v jq >/dev/null || die "jq not found"

skills() { npx -y skills "$@"; }
agent_args=()
for a in "${agents[@]}"; do agent_args+=(-a "$a"); done

if [[ $action == update ]]; then
  skills update "${scope[@]:--p}" -y
  echo "OpenCode plugins on #$BRANCH update themselves."
  exit 0
fi

available=()
for d in "$REPO_ROOT"/plugins/*/; do available+=("$(basename "$d")"); done

if ((${#plugins[@]} == 0)); then
  [[ -t 0 ]] || die "no plugins named (available: ${available[*]})"
  for p in "${available[@]}"; do
    read -rp "Install $p? [y/N] " ans
    [[ $ans == [yY]* ]] && plugins+=("$p")
  done
  ((${#plugins[@]})) || { echo "Nothing selected."; exit 0; }
fi

for p in "${plugins[@]}"; do
  [[ -d $REPO_ROOT/plugins/$p ]] || die "unknown plugin: $p (available: ${available[*]})"
done

wants_opencode() {
  ((${#agents[@]} == 0)) && command -v opencode >/dev/null && return 0
  local a; for a in "${agents[@]}"; do [[ $a == opencode ]] && return 0; done
  return 1
}

source_repo=$REPO
((dev)) && source_repo=$REPO_ROOT

for p in "${plugins[@]}"; do
  dir=$REPO_ROOT/plugins/$p
  own=()
  [[ -d $dir/skills ]] && for s in "$dir"/skills/*/; do own+=("$(basename "$s")"); done
  hook_spec="github:$REPO#$BRANCH::path:plugins/$p"

  echo "==> $action $p"
  if [[ $action == uninstall ]]; then
    ((${#own[@]})) && skills remove "${own[@]}" "${scope[@]}" "${agent_args[@]}" -y
    if [[ -f $dir/package.json ]] && command -v opencode >/dev/null; then
      opencode plugin remove "$hook_spec" || true
    fi
    continue
  fi

  if ((${#own[@]})); then
    skill_args=(); for s in "${own[@]}"; do skill_args+=(--skill "$s"); done
    skills add "$source_repo" "${skill_args[@]}" "${scope[@]}" "${agent_args[@]}" -y
  fi

  if [[ -f $dir/dependencies.json ]]; then
    while IFS= read -r dep; do
      repo=$(jq -r '.repo' <<<"$dep")
      ref=$(jq -r '.ref // empty' <<<"$dep")
      mapfile -t dep_skills < <(jq -r '.skills[]?' <<<"$dep")
      skill_args=(); for s in "${dep_skills[@]}"; do skill_args+=(--skill "$s"); done
      ((${#skill_args[@]})) || skill_args=(--skill '*')
      skills add "$repo${ref:+@$ref}" "${skill_args[@]}" "${scope[@]}" "${agent_args[@]}" -y
    done < <(jq -c '.[]' "$dir/dependencies.json")
  fi

  if [[ -f $dir/package.json ]]; then
    if wants_opencode; then
      command -v opencode >/dev/null || die "opencode not found but --agent opencode given"
      if ((dev)); then
        echo "    --dev: add \"$dir\" to \"plugins\" in opencode.json to test the local hook"
      else
        opencode plugin add "$hook_spec"
      fi
      ((${#scope[@]})) || echo "    note: the OpenCode hook is always installed globally"
    fi
    for a in "${agents[@]}"; do
      [[ $a == opencode ]] || echo "    warning: $p's Companion Hook is unavailable on $a; its Companion Skill may not load reliably"
    done
  fi
done
