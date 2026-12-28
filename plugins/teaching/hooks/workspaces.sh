#!/usr/bin/env bash
# Sourced by load-pedagogy.sh and check-plan.sh. index.ts and omp/omp.ts mirror this search.

# Prints every teach workspace (a folder holding MISSION.md and lessons/) that a session in $1 can use:
#   - $1, its direct subfolders and its learn/*/
#   - each folder above $1, up to the repo root
#   - the repo root's learn/*/
# The search above $1 looks at learn/ only at the repo root, so one ~/learn does not
# make every folder under the home directory a teach session.
teach_workspaces() {
  local dir=$1 d
  [[ -d $dir ]] || return 0
  local -a found=("$dir" "$dir"/*/ "$dir"/learn/*/)
  while [[ ! -e $dir/.git && $dir == */* && $dir != / ]]; do
    dir=${dir%/*}
    found+=("${dir:-/}")
  done
  [[ -e $dir/.git ]] && found+=("$dir"/learn/*/)
  for d in "${found[@]}"; do
    d=${d%/}
    [[ -f $d/MISSION.md && -d $d/lessons ]] && printf '%s\n' "$d"
  done | sort -u
}
