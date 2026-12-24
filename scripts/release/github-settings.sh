#!/usr/bin/env bash
# Applies the settings of the GitHub repository. Needs gh with admin rights, and can run again.
set -euo pipefail

repo=repos/netunolabs/orbitpack

api() {
  gh api --silent "$@"
}

ruleset() {
  local name=$1 id
  id=$(gh api "$repo/rulesets?includes_parents=false" --jq ".[] | select(.name == \"$name\") | .id")
  if [[ -n $id ]]; then
    api -X PUT "$repo/rulesets/$id" --input ".github/rulesets/$name.json"
  else
    api -X POST "$repo/rulesets" --input ".github/rulesets/$name.json"
  fi
}

echo "[settings] merges: squash only, and the PR title alone becomes the commit that semantic-release reads"
api -X PATCH "$repo" -F allow_squash_merge=true -F allow_merge_commit=false \
  -F allow_rebase_merge=false -F delete_branch_on_merge=true \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK

echo "[settings] rulesets: main (also on next) and tags"
ruleset main
ruleset tags

echo "[settings] actions: pinned by SHA, read-only token, approval for every outside contributor"
api -X PUT "$repo/actions/permissions" -F enabled=true -f allowed_actions=all \
  -F sha_pinning_required=true
api -X PUT "$repo/actions/permissions/workflow" -f default_workflow_permissions=read \
  -F can_approve_pull_request_reviews=false
api -X PUT "$repo/actions/permissions/fork-pr-contributor-approval" \
  -f approval_policy=all_external_contributors

echo "[settings] environments: npm from main and next, homebrew only from main"
for environment in npm homebrew; do
  api -X PUT "$repo/environments/$environment" --input - <<'JSON'
{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
JSON
  policies=$repo/environments/$environment/deployment-branch-policies
  branches=(main)
  [[ $environment == npm ]] && branches+=(next)
  for branch in "${branches[@]}"; do
    if ! gh api "$policies" --jq '.branch_policies[].name' | grep -qx "$branch"; then
      api -X POST "$policies" -f name="$branch" -f type=branch
    fi
  done
done

echo "[settings] security: immutable releases, private reports, Dependabot, secrets and CodeQL"
api -X PUT "$repo/immutable-releases"
api -X PUT "$repo/private-vulnerability-reporting"
api -X PUT "$repo/vulnerability-alerts"
api -X PUT "$repo/automated-security-fixes"
api -X PATCH "$repo" --input - <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON
api -X PATCH "$repo/code-scanning/default-setup" --input - <<'JSON'
{
  "state": "configured",
  "query_suite": "default",
  "threat_model": "remote_and_local",
  "languages": ["javascript-typescript", "actions"]
}
JSON

echo "[settings] ok"
