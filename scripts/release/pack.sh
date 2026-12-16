#!/usr/bin/env bash
# Makes the npm tarball of dist/ with this version, installs it in an empty folder and runs it.
set -euo pipefail

version=$1
tarball=orbitpack-$version.tgz
work=$(mktemp -d "${TMPDIR:-/tmp}/orbitpack.XXXXXX")

# package.json stays at 0.0.0 in the repository: only the tarball has the real version.
cp package.json "$work/package.json"
trap 'cp "$work/package.json" package.json; rm -rf "$work"' EXIT
npm version "$version" --no-git-tag-version --allow-same-version >/dev/null
npm pack

npm install --prefix "$work/installed" --no-audit --no-fund "./$tarball"
found=$("$work/installed/node_modules/.bin/orbitpack" --version)
if [[ $found != "$version" ]]; then
  echo "$tarball says that its version is $found" >&2
  exit 1
fi
echo "[pack] $tarball"
