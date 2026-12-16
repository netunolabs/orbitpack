#!/usr/bin/env bash
# The quality gate of the production code.

# shellcheck source=scripts/quality/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

cd "$QUALITY_ROOT" || exit 2

BIN="$QUALITY_ROOT/node_modules/.bin"
CFG="$QUALITY_ROOT/scripts/quality/config"

preflight() {
  local count
  if [ ! -d "$QUALITY_ROOT/node_modules/typescript" ] || [ ! -x "$BIN/oxlint" ]; then
    echo "the dependencies are not installed (just install)."
    return 1
  fi
  count="$(find "$QUALITY_ROOT/src" -type f -name '*.ts' | wc -l | tr -d ' ')"
  echo "src: $count TypeScript files."
  [ "$count" -ge 1 ]
}

in_dir() {
  local dir="$1"
  shift
  (cd "$dir" && "$@")
}

step "preflight: dependencies and code" preflight

# From the config folder, or Biome also finds the root biome.json.
step "biome: complexity 15, params 4" in_dir "$CFG" "$BIN/biome" lint \
  --config-path=biome.gate.jsonc --diagnostic-level=error --max-diagnostics=none \
  --reporter=summary "$QUALITY_ROOT/src"

step "oxlint: file 300, function 60, nesting 3" "$BIN/oxlint" -c "$CFG/oxlint.size.jsonc" src

step "oxlint: typed rules" env "OXLINT_TSGOLINT_PATH=$BIN/tsgolint" \
  "$BIN/oxlint" -c "$CFG/oxlint.types.jsonc" --type-aware src tests

step "knip: files, exports, dependencies" "$BIN/knip" \
  --config "$CFG/knip.jsonc" --no-progress --no-config-hints

step "depcruise: orphans, cycles and layers" "$BIN/depcruise" src \
  --config "$CFG/depcruise.cjs" --output-type err

step "ast-grep: house rules" "$BIN/ast-grep" scan \
  --rule "$CFG/ast-grep.yml" --report-style short src

step "jscpd: no clones" "$BIN/jscpd" src -c "$CFG/jscpd.json" \
  --threshold 0 --no-colors --no-tips

finish
