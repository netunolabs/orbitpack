#!/usr/bin/env bash
# Allows the AI review only for an open, non-draft PR from this repository with all
# checks green. Writes ok, pr, sha and base to $GITHUB_OUTPUT.
set -euo pipefail

: "${GH_REPO:?}" "${GITHUB_OUTPUT:?}"
SHA="${SHA:-}"
PR="${PR:-}"
FORCE="${FORCE:-false}"
DRY_RUN="${DRY_RUN:-false}"
HAS_KEY="${HAS_KEY:-false}"
RUN_URL="${RUN_URL:-}"
IGNORE="${IGNORE:-^(review|review / .+)$}"
PARTIAL_LABEL="${PARTIAL_LABEL:-review-partial}"
# A pending mark older than this belongs to a run that died without closing the status.
STALE_SECONDS="${STALE_SECONDS:-5400}"

skip() {
  echo "no review: $1"
  echo "ok=false" >>"$GITHUB_OUTPUT"
  exit 0
}

[[ "$HAS_KEY" == true ]] || skip "the REVIEW_ANTHROPIC_API_KEY secret is missing"

if [[ -z "$PR" ]]; then
  [[ -n "$SHA" ]] || skip "the event does not name the commit"
  PR=$(gh api "repos/$GH_REPO/commits/$SHA/pulls" |
    jq -r --arg sha "$SHA" '[.[] | select(.state == "open" and .head.sha == $sha)][0].number // empty')
  [[ -n "$PR" ]] || skip "no open PR ends at commit $SHA"
fi

info=$(gh pr view "$PR" --json state,isDraft,isCrossRepository,headRefOid,baseRefName,labels)
read -r state draft fork head base partial < <(jq -r --arg label "$PARTIAL_LABEL" \
  '[.state, .isDraft, .isCrossRepository, .headRefOid, .baseRefName, any(.labels[]; .name == $label)] | @tsv' <<<"$info")

[[ "$state" == OPEN ]] || skip "PR #$PR is not open"
[[ "$draft" == false ]] || skip "PR #$PR is a draft"
# The automatic triggers run on the base, with the secret, even for a fork: only this line stops the fork.
[[ "$fork" == false || ("$FORCE" == true && -n "$SHA") ]] ||
  skip "PR #$PR comes from a fork: run it by hand with the SHA of the diff you read"
[[ -z "$SHA" || (${#SHA} -ge 7 && "$head" == "$SHA"*) ]] || skip "commit $SHA is not the last one of PR #$PR"

if [[ "$FORCE" != true ]]; then
  [[ "$partial" == false ]] || skip "PR #$PR has the $PARTIAL_LABEL label: run it by hand or remove the label"
  claim=$(gh api "repos/$GH_REPO/commits/$head/statuses" | jq -r --arg run "$RUN_URL" --argjson stale "$STALE_SECONDS" '
    [.[] | select(.context == "review")][0] // empty
    | if .state == "pending" and ((.target_url == $run and $run != "") or (.updated_at | fromdateiso8601) < now - $stale)
      then "abandoned" else .state end')
  [[ "$claim" != pending && "$claim" != success ]] || skip "commit $head already has a review ($claim)"
fi

err=$(mktemp)
trap 'rm -f "$err"' EXIT
if ! checks=$(gh pr checks "$PR" --json name,bucket 2>"$err"); then
  grep -q 'no checks reported' "$err" && skip "PR #$PR has no checks yet"
  jq -e 'type == "array"' <<<"$checks" >/dev/null 2>&1 || {
    cat "$err" >&2
    exit 1
  }
fi
relevant=$(jq --arg ignore "$IGNORE" '[.[] | select(.name | test($ignore) | not)]' <<<"$checks")
jq -e 'length > 0' <<<"$relevant" >/dev/null || skip "PR #$PR has no checks yet"

waiting=$(jq -r '[.[] | select(.bucket != "pass" and .bucket != "skipping") | "\(.name) (\(.bucket))"] | join(", ")' <<<"$relevant")
[[ -z "$waiting" ]] || skip "checks that did not pass: $waiting"

required=$(gh api "repos/$GH_REPO/rules/branches/$base" \
  --jq '.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context')
while IFS= read -r context; do
  [[ -n "$context" ]] || continue
  jq -e --arg c "$context" 'any(.[]; .name == $c)' <<<"$relevant" >/dev/null ||
    skip "the required check $context has not appeared yet"
done <<<"$required"

if [[ "$DRY_RUN" != true ]]; then
  args=(-X POST "repos/$GH_REPO/statuses/$head" -f state=pending -f context=review -f "description=The AI review is running.")
  [[ -z "$RUN_URL" ]] || args+=(-f "target_url=$RUN_URL")
  gh api "${args[@]}" >/dev/null
fi

printf 'ok=true\npr=%s\nsha=%s\nbase=%s\n' "$PR" "$head" "$base" >>"$GITHUB_OUTPUT"
echo "review allowed: PR #$PR, commit $head"
