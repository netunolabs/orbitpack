#!/usr/bin/env bash
# Waits until the public tap has the formula of this version, or of a newer one.
set -euo pipefail

version=$1
formula=https://raw.githubusercontent.com/netunolabs/homebrew-tap/main/Formula/orbitpack.rb

for _ in {1..75}; do
  current=$(curl -fsSL "$formula" 2>/dev/null | sed -nE 's|^ *url ".*/orbitpack-(.+)\.tgz"$|\1|p' || true)
  if [[ -n $current && $(printf '%s\n%s\n' "$version" "$current" | sort -V | tail -n 1) == "$current" ]]; then
    echo "[tap] the formula has orbitpack $current"
    exit 0
  fi
  sleep 60
done

echo "After 75 minutes the formula of the tap is at ${current:-no version}, not at $version. Start the update by hand:" >&2
echo "  gh workflow enable update.yml --repo netunolabs/homebrew-tap" >&2
echo "  gh workflow run update.yml --repo netunolabs/homebrew-tap" >&2
exit 1
