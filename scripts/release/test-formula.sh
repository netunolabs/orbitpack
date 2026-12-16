#!/usr/bin/env bash
# Audits, installs and tests the formula with a local tarball, in a temporary tap.
set -euo pipefail

tarball=$1
tap=orbitpack/ci
formula=$tap/orbitpack

if brew list --formula orbitpack >/dev/null 2>&1; then
  echo "orbitpack is already installed with Homebrew: remove it first (brew uninstall orbitpack)" >&2
  exit 1
fi

# On a developer's Mac, autoremove would also take formulas that have nothing to do with this.
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_AUTOREMOVE=1
trap 'brew untap --force "$tap"; brew untrust "$tap"' EXIT
brew tap-new --no-git "$tap"
bash scripts/release/render-formula.sh "$tarball" >"$(brew --repository "$tap")/Formula/orbitpack.rb"

# `install` trusts a formula by its full name, `audit` and `test` do not.
brew trust "$tap"
brew audit --strict --formula "$formula"
brew install --build-from-source "$formula"
brew test "$formula"
