#!/usr/bin/env bash
set -euo pipefail

# The App verifies pushes asynchronously. Only trust the newest exact match.
endpoint="repos/${GITHUB_REPOSITORY:?}/commits/${GITHUB_SHA:?}/check-runs?app_id=6070083&check_name=Treewitness%20%2F%20local-quality&filter=all&per_page=100"
for attempt in {1..30}; do
  run=$(gh api --paginate "$endpoint" | jq -sc --arg sha "$GITHUB_SHA" '
    [.[].check_runs[] | select(.head_sha == $sha and .app.id == 6070083 and .name == "Treewitness / local-quality")]
    | max_by(.id)')
  state=$(jq -r 'if .status == "completed" then .conclusion else "pending" end' <<<"$run")
  case "$state" in
    success) exit 0 ;;
    pending) sleep 10 ;;
    *)
      echo "Treewitness concluded $state on $GITHUB_SHA" >&2
      # The conclusion alone does not say which finding failed the push.
      jq -r '"html_url: \(.html_url // "")", "output.title: \(.output.title // "")", "output.summary:", (.output.summary // "")' <<<"$run" >&2
      exit 1 ;;
  esac
done
echo "Timed out waiting for Treewitness on $GITHUB_SHA" >&2
exit 1
