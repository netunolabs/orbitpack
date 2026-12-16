#!/usr/bin/env bash
# Runs every step, even after one fails, to show the whole debt.
# `step` shows the output only on failure (QUALITY_VERBOSE=1: always).

set -uo pipefail

# Every path in the gate is relative to the repository root.
QUALITY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export QUALITY_ROOT

_quality_names=()
_quality_codes=()
_quality_secs=()

step() {
  local name="$1"
  shift
  local log started code
  log="$(mktemp "${TMPDIR:-/tmp}/quality.XXXXXX")"
  started=$SECONDS
  printf '▸ %s\n' "$name"
  "$@" >"$log" 2>&1
  code=$?
  _quality_names+=("$name")
  _quality_codes+=("$code")
  _quality_secs+=("$((SECONDS - started))")
  if [ "$code" -ne 0 ] || [ "${QUALITY_VERBOSE:-0}" = "1" ]; then
    # The tail is enough to act on; QUALITY_TAIL=100000 shows everything.
    tail -n "${QUALITY_TAIL:-60}" "$log"
    printf '  (exit %s)\n\n' "$code"
  fi
  rm -f "$log"
}

finish() {
  local failed=0 i
  printf '\n%-10s %-9s %s\n' "result" "seconds" "step"
  for i in "${!_quality_names[@]}"; do
    if [ "${_quality_codes[$i]}" -eq 0 ]; then
      printf '%-10s %-9s %s\n' "ok" "${_quality_secs[$i]}" "${_quality_names[$i]}"
    else
      printf '%-10s %-9s %s\n' "FAILED" "${_quality_secs[$i]}" "${_quality_names[$i]}"
      failed=$((failed + 1))
    fi
  done
  if [ "$failed" -gt 0 ]; then
    printf '\n%s of %s quality steps failed.\n' "$failed" "${#_quality_names[@]}"
    exit 1
  fi
  printf '\nAll %s quality steps passed.\n' "${#_quality_names[@]}"
}
