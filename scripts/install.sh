#!/usr/bin/env bash
# Install this repo's Plugins on any Harness (see docs/adr/0003).
#
# Usage:
#   scripts/install.sh [options] [plugin...]
#
# Options:
#   -a, --agent <id>   Target Harness (repeatable): claude-code, opencode, omp,
#                      or any other skills CLI agent id (codex, cursor, ...).
#                      Default: ask, with detected Harnesses pre-selected.
#   --project          Install into the current project instead of user-wide.
#   --dev              Install from this checkout instead of GitHub.
#   --update           Update everything installed for the chosen Harnesses.
#   --uninstall        Remove the named plugins (dependencies are kept).
#   -h, --help         Show this help.
#
# With no plugin names, asks which plugins to install.
# Harness Adapters:
#   claude-code  whole Plugin via the Claude marketplace (skills, hooks, deps)
#   opencode     skills + deps via `skills` CLI; hook via `opencode plugin add`
#   omp          skills + deps via `skills` CLI; hook via omp marketplace
#   other        skills + deps via `skills` CLI; no hook (warning)
# The skills CLI runs with DISABLE_TELEMETRY=1.

set -euo pipefail

REPO="RhysWheater/workbench"
BRANCH="main"
MARKETPLACE="rhys-workbench"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OMP_CATALOG="$REPO_ROOT/.omp-plugin/marketplace.json"
export DISABLE_TELEMETRY=1

agents=() plugins=() project=0 dev=0 action=install

usage() { sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'; }
die() { echo "error: $*" >&2; exit 1; }
warn() { echo "    warning: $*" >&2; }
has() { command -v "$1" >/dev/null; }

while (($#)); do
  case "$1" in
    -a|--agent) agents+=("${2:?--agent needs a value}"); shift ;;
    --project) project=1 ;;
    --dev) dev=1 ;;
    --update) action=update ;;
    --uninstall) action=uninstall ;;
    -h|--help) usage; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) plugins+=("$1") ;;
  esac
  shift
done

has jq || die "jq not found"

# --- Harness selection -------------------------------------------------------
if ((${#agents[@]} == 0)); then
  [[ -t 0 ]] || die "no Harness given; pass -a <id> (e.g. -a opencode)"
  for h in claude-code opencode omp; do
    bin=$h; [[ $h == claude-code ]] && bin=claude
    if has "$bin"; then def=Y; else def=N; fi
    read -rp "Install for $h? [$( [[ $def == Y ]] && echo Y/n || echo y/N )] " ans
    ans=${ans:-$def}
    [[ $ans == [yY]* ]] && agents+=("$h")
  done
  ((${#agents[@]})) || { echo "No Harness selected."; exit 0; }
fi

skill_agents=()   # Harnesses whose skills go through the skills CLI
claude=0
for a in "${agents[@]}"; do
  case "$a" in
    claude-code) claude=1 ;;
    omp) skill_agents+=(pi) ;;   # omp reads the Pi/universal ~/.agents/skills
    *) skill_agents+=("$a") ;;
  esac
done
wants() { local a; for a in "${agents[@]}"; do [[ $a == "$1" ]] && return 0; done; return 1; }

if ((${#skill_agents[@]})); then
  has node || die "node not found; the skills CLI needs Node >= 22.20"
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=20)?0:1)' \
    || die "Node $(node -v) is too old; the skills CLI needs >= 22.20"
fi
((claude)) && ! has claude && die "claude not found but -a claude-code given"
wants opencode && ! has opencode && die "opencode not found but -a opencode given"
wants omp && ! has omp && die "omp not found but -a omp given"

skills() { npx -y skills "$@"; }
scope=(-g); ((project)) && scope=()
agent_args=(); for a in "${skill_agents[@]}"; do agent_args+=(-a "$a"); done
cscope=(); ((project)) && cscope=(--scope project)

# --- Update -----------------------------------------------------------------
if [[ $action == update ]]; then
  if ((claude)); then
    echo "==> claude-code"
    claude plugin marketplace update "$MARKETPLACE"
    claude plugin list --json 2>/dev/null | jq -r ".[]?.id // empty | select(endswith(\"@$MARKETPLACE\"))" \
      | while read -r id; do claude plugin update "$id" "${cscope[@]}"; done
  fi
  if wants omp; then
    echo "==> omp"
    omp plugin marketplace update "$MARKETPLACE"
    omp plugin upgrade "${cscope[@]}"
  fi
  if ((${#skill_agents[@]})); then
    echo "==> skills"
    if ((project)); then skills update -p -y; else skills update -g -y; fi
  fi
  wants opencode && echo "OpenCode plugins on #$BRANCH update themselves."
  exit 0
fi

# --- Plugin selection -------------------------------------------------------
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

# Claude Code hooks are shell scripts; each plugin lists the commands they need in hooks/requires.
# A missing one would make the hooks exit early at runtime, so refuse to install without it.
if ((claude)) && [[ $action == install ]]; then
  for p in "${plugins[@]}"; do
    req=$REPO_ROOT/plugins/$p/hooks/requires
    [[ -f $req ]] || continue
    while IFS= read -r cmd; do
      [[ -z $cmd || $cmd == \#* ]] && continue
      has "$cmd" || die "$p's hooks need '$cmd', which is not installed (e.g. sudo apt install $cmd)"
    done <"$req"
  done
fi

source_repo=$REPO; ((dev)) && source_repo=$REPO_ROOT
omp_hook_name() {   # omp catalog entry for plugins/<p>/omp, if any
  [[ -f $OMP_CATALOG ]] || return 0
  jq -r --arg s "./plugins/$1/omp" '.plugins[] | select(.source == $s) | .name' "$OMP_CATALOG"
}
ensure_marketplace() {   # $1 = claude|omp
  if "$1" plugin marketplace list 2>/dev/null | grep -q "$MARKETPLACE"; then return; fi
  "$1" plugin marketplace add "$REPO"
}

failures=0
check() { if "$@" >/dev/null 2>&1; then echo "    ok: $label"; else echo "    MISSING: $label" >&2; failures=$((failures + 1)); fi; }

for p in "${plugins[@]}"; do
  dir=$REPO_ROOT/plugins/$p
  own=(); [[ -d $dir/skills ]] && for s in "$dir"/skills/*/; do own+=("$(basename "$s")"); done
  oc_spec="github:$REPO#$BRANCH::path:plugins/$p"
  omp_hook=$(omp_hook_name "$p")
  echo "==> $action $p"

  # Claude Code: whole Plugin natively.
  if ((claude)); then
    if [[ $action == uninstall ]]; then
      claude plugin uninstall "$p@$MARKETPLACE" "${cscope[@]}" || true
    elif ((dev)); then
      echo "    claude-code --dev: run 'claude --plugin-dir $dir' to test the local plugin"
    else
      ensure_marketplace claude
      claude plugin install "$p@$MARKETPLACE" "${cscope[@]}"
    fi
  fi

  # Everyone else: skills CLI for skills + dependencies.
  if ((${#skill_agents[@]})); then
    if [[ $action == uninstall ]]; then
      ((${#own[@]})) && skills remove "${own[@]}" "${scope[@]}" "${agent_args[@]}" -y
    else
      if ((${#own[@]})); then
        args=(); for s in "${own[@]}"; do args+=(--skill "$s"); done
        skills add "$source_repo" "${args[@]}" "${scope[@]}" "${agent_args[@]}" -y
      fi
      if [[ -f $dir/dependencies.json ]]; then
        while IFS= read -r dep; do
          repo=$(jq -r '.repo' <<<"$dep"); ref=$(jq -r '.ref // empty' <<<"$dep")
          args=(); while IFS= read -r s; do args+=(--skill "$s"); done < <(jq -r '.skills[]?' <<<"$dep")
          ((${#args[@]})) || args=(--skill '*')
          skills add "$repo${ref:+@$ref}" "${args[@]}" "${scope[@]}" "${agent_args[@]}" -y
        done < <(jq -c '.[]' "$dir/dependencies.json")
      fi
    fi
  fi

  # Companion Hooks, natively per Harness.
  if wants opencode && [[ -f $dir/package.json ]]; then
    if [[ $action == uninstall ]]; then
      opencode plugin remove "$oc_spec" || true
    elif ((dev)); then
      echo "    opencode --dev: add \"$dir\" to \"plugins\" in opencode.json to test the local hook"
    else
      opencode plugin add "$oc_spec"
      ((project)) && echo "    note: the OpenCode hook is always installed user-wide"
    fi
  fi
  if wants omp && [[ -n $omp_hook ]]; then
    if [[ $action == uninstall ]]; then
      omp plugin uninstall "$omp_hook@$MARKETPLACE" "${cscope[@]}" 2>/dev/null \
        || omp plugin uninstall "$omp_hook" 2>/dev/null || true
    elif ((dev)); then
      omp plugin link "$dir/omp"
    else
      ensure_marketplace omp
      omp plugin install "$omp_hook@$MARKETPLACE" "${cscope[@]}"
    fi
  fi
  for a in "${agents[@]}"; do
    case "$a" in claude-code|opencode|omp) ;; *)
      [[ -f $dir/package.json || -n $omp_hook ]] && warn "$p's Companion Hook is unavailable on $a; its Companion Skill may not load reliably" ;;
    esac
  done

  # Verify (install only, user-wide).
  if [[ $action == install ]] && ((!project && !dev)); then
    if ((claude)); then label="claude-code: $p plugin"; check sh -c "claude plugin list | grep -q '$p@$MARKETPLACE'"; fi
    if ((${#skill_agents[@]})); then
      for s in "${own[@]}"; do label="skill $s"; check test -f "$HOME/.agents/skills/$s/SKILL.md"; done
    fi
    if wants opencode && [[ -f $dir/package.json ]]; then label="opencode: $p hook"; check sh -c "opencode plugin list | grep -qF '$oc_spec'"; fi
    if wants omp && [[ -n $omp_hook ]]; then label="omp: $omp_hook"; check sh -c "omp plugin list | grep -q '$omp_hook'"; fi
  fi
done

((failures == 0)) || die "$failures item(s) failed verification"
