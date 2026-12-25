#!/usr/bin/env bash
# Bump plugin versions and push, so Claude Code picks up new/changed skills.
# Commit your own changes first: this commits only the version bump.
#
# Usage:
#   ./scripts/bump-and-publish.sh [patch|minor|major]  (default: patch)
#
# What it does:
#   1. Bumps the version in every plugin.json (semver component you choose)
#   2. Commits and pushes
#
# It leaves the local plugin cache alone: the cache is keyed by version, so a bump is
# enough, and deleting it breaks the hooks of every running session.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUMP="${1:-patch}"

if [ -n "$(git -C "$REPO_ROOT" status --porcelain)" ]; then
  echo "error: uncommitted changes would be left out of this publish; commit or stash them first:" >&2
  git -C "$REPO_ROOT" status --short >&2
  exit 1
fi

bump_version() {
  local ver="$1"
  local part="$2"
  IFS='.' read -r major minor patch <<< "$ver"
  case "$part" in
    major) echo "$((major + 1)).0.0" ;;
    minor) echo "$major.$((minor + 1)).0" ;;
    patch) echo "$major.$minor.$((patch + 1))" ;;
    *) echo >&2 "Unknown bump type: $part (use patch|minor|major)"; exit 1 ;;
  esac
}

echo "==> Bumping all plugin versions ($BUMP)"

find "$REPO_ROOT/plugins" -path '*/.claude-plugin/plugin.json' | while read -r pjson; do
  old_ver=$(grep -oP '"version"\s*:\s*"\K[^"]+' "$pjson")
  new_ver=$(bump_version "$old_ver" "$BUMP")
  sed -i "s/\"version\": \"$old_ver\"/\"version\": \"$new_ver\"/" "$pjson"
  plugin_name=$(jq -r '.name' "$pjson")
  echo "    $plugin_name: $old_ver -> $new_ver"
done

OMP_CATALOG="$REPO_ROOT/.omp-plugin/marketplace.json"
if [ -f "$OMP_CATALOG" ]; then
  echo "==> Bumping omp catalog versions ($BUMP)"
  for i in $(jq -r '.plugins | keys[]' "$OMP_CATALOG"); do
    old_ver=$(jq -r ".plugins[$i].version" "$OMP_CATALOG")
    new_ver=$(bump_version "$old_ver" "$BUMP")
    src=$(jq -r ".plugins[$i].source" "$OMP_CATALOG")
    tmp=$(mktemp)
    jq --indent 2 ".plugins[$i].version = \"$new_ver\"" "$OMP_CATALOG" > "$tmp" && mv "$tmp" "$OMP_CATALOG"
    tmp=$(mktemp)
    jq --indent 2 ".version = \"$new_ver\"" "$REPO_ROOT/$src/package.json" > "$tmp" && mv "$tmp" "$REPO_ROOT/$src/package.json"
    echo "    $(jq -r ".plugins[$i].name" "$OMP_CATALOG"): $old_ver -> $new_ver"
  done
fi

echo "==> Committing and pushing"
cd "$REPO_ROOT"
git add -A plugins/ .omp-plugin/
git commit -m "Bump plugin versions ($BUMP)"
git push

echo ""
branch=$(git branch --show-current)
if [ "$branch" = main ]; then
  echo "Done. Run '/plugin marketplace update rhys-workbench', update the plugins, then start a new session."
else
  echo "Done, on branch '$branch'. The marketplace installs from main, so merge before updating the plugins."
fi
