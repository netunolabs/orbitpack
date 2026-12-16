#!/usr/bin/env bash
# Prints the Homebrew formula of a version on npm, or of a local tarball.
# The tap runs this file from the tag of each release.
set -euo pipefail

source=$1
if [[ -f $source ]]; then
  url=file://$(cd "$(dirname "$source")" && pwd)/$(basename "$source")
else
  url=https://registry.npmjs.org/orbitpack/-/orbitpack-$source.tgz
fi
sha256=$(curl -fsSL --retry 3 "$url" | shasum -a 256 | cut -d ' ' -f 1)

sed -e "s|@URL@|$url|" -e "s|@SHA256@|$sha256|" \
  "$(dirname "$0")/../../packaging/homebrew/orbitpack.rb"
