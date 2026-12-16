#!/usr/bin/env bash
# Starts the update of the Homebrew tap with gh, and waits until its formula has this version.
set -euo pipefail

version=$1
tap=netunolabs/homebrew-tap

on_npm() {
  curl -fsSL https://registry.npmjs.org/orbitpack/latest 2>/dev/null | jq -r .version
}

on_tap() {
  curl -fsSL "https://raw.githubusercontent.com/$tap/main/Formula/orbitpack.rb" 2>/dev/null |
    sed -nE 's|^ *url ".*/orbitpack-(.+)\.tgz"$|\1|p'
}

# Tries once a minute until the function prints this version or a newer one.
wait_until() {
  local place=$1 minutes=$2 current=''
  while ((minutes-- > 0)); do
    current=$("$place" || true)
    if [[ -n $current && $(printf '%s\n%s\n' "$version" "$current" | sort -V | tail -n 1) == "$current" ]]; then
      echo "[tap] $place: $current"
      return
    fi
    ((minutes == 0)) || sleep 60
  done
  echo "[tap] $place: ${current:-no version}" >&2
  return 1
}

wait_until on_tap 1 2>/dev/null && exit 0

# npm can hold a new version for review, and the tap would not find it.
if ! wait_until on_npm 30; then
  echo "npm does not show orbitpack $version yet. Run this again later." >&2
  exit 1
fi

# A workflow in a repository with no activity for 60 days is disabled.
if gh workflow enable update.yml --repo "$tap" && gh workflow run update.yml --repo "$tap"; then
  echo "[tap] the update started"
else
  echo "::warning::This job could not start the update of the tap. Run \`just update-tap $version\` with your own login: see RELEASING.md."
fi

if ! wait_until on_tap 45; then
  echo "The tap does not have orbitpack $version. See https://github.com/$tap/actions" >&2
  exit 1
fi
