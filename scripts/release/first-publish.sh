#!/usr/bin/env bash
# Publishes 0.0.0 on npm by hand, then allows ci.yml to publish the next versions.
# Any argument makes it a dry run.
set -euo pipefail

dry_run=${1:-}
version=0.0.0
tarball=./orbitpack-$version.tgz

on_npm() {
  npm view "orbitpack@$version" version >/dev/null 2>&1
}

if [[ -z $dry_run ]]; then
  if ! user=$(npm whoami 2>/dev/null); then
    echo "npm is not logged in: run 'npm login' and try again" >&2
    exit 1
  fi
  if [[ -n $(git status --porcelain) ]]; then
    echo "there are changes without a commit: what goes to npm must match a commit" >&2
    exit 1
  fi
fi

if on_npm; then
  echo "orbitpack $version is already on npm"
else
  bash scripts/release/pack.sh "$version"
  npm publish "$tarball" --dry-run
  if [[ -z $dry_run ]]; then
    read -r -p "Publish orbitpack $version on npm as $user? (y/N) " answer
    [[ $answer == y ]] || exit 1
    npm publish "$tarball"
    until on_npm; do
      echo "npm is reviewing the new version, next check in 30 seconds"
      sleep 30
    done
  fi
fi

npm trust github orbitpack --file ci.yml --repo netunolabs/orbitpack --env npm \
  --allow-publish ${dry_run:+--dry-run}
echo "npm drops this permission if ci.yml does not publish a version within 2 days."
