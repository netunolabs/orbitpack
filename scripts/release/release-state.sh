#!/usr/bin/env bash
# Prints `version=X.Y.Z` for the release tag on HEAD, or `version=` without one.
# Creates the GitHub Release when a failed run left only the tag.
set -euo pipefail

# v0.0.0 is where the versions start, and it was published by hand.
tag=$(git tag --points-at HEAD --list 'v[0-9]*' | grep -vx 'v0\.0\.0' | head -n 1 || true)

if [[ -n $tag ]] && ! gh release view "$tag" >/dev/null 2>&1; then
  gh release create "$tag" --verify-tag --title "$tag" --generate-notes >&2
fi
echo "version=${tag#v}"
