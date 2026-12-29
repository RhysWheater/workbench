#!/usr/bin/env bash
# Install this repo's Plugins on any Harness: checks for Node, then runs install.mjs with the
# same arguments. For usage: scripts/install.sh --help
set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }

command -v node >/dev/null || die "node not found; the installer needs Node >= 22.20"
version=$(node --version) || die "'node --version' failed; the installer needs Node >= 22.20"
[[ $version =~ ^v([0-9]+)\.([0-9]+)\. ]] || die "cannot read Node version '$version'; the installer needs Node >= 22.20"
major=${BASH_REMATCH[1]} minor=${BASH_REMATCH[2]}
((major > 22 || (major == 22 && minor >= 20))) || die "Node $version is too old; the installer needs Node >= 22.20"

exec node "$(dirname "$0")/install.mjs" "$@"
