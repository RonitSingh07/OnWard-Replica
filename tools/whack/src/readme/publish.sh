#!/usr/bin/env bash
# Generates the README inside GitHub Actions and publishes it the way WHACK_MODE says.
set -euo pipefail

tool="$GITHUB_ACTION_PATH"
branch="$GITHUB_REF_NAME"
out() { echo "$1" >> "${GITHUB_OUTPUT:-/dev/null}"; }

case "$WHACK_MODE" in commit | pull-request | check) ;; *) echo "::error::mode must be commit, pull-request or check"; exit 1 ;; esac

if [ "$WHACK_MODE" = check ]; then
  node "$tool/bin/whack.js" readme --check
  exit 0
fi

node "$tool/bin/whack.js" readme --explain 2>&1 | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
# The path comes from .whackiest.json, so it is read the same way the generator reads it.
readme=$(node --input-type=module -e "const { loadConfig } = await import(process.argv[1]); console.log(loadConfig('.').readme.path)" "$tool/src/config.js")
git add -- "$readme"
if git diff --cached --quiet -- "$readme"; then
  out changed=false
  echo "The README already matches the project."
  exit 0
fi
out changed=true
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
# The README commit follows the same convention as every other commit.
git commit --quiet --no-verify -m 'scribble: refresh readme for recent changes' -- "$readme"

if [ "$WHACK_MODE" = pull-request ]; then
  git push --force origin "HEAD:refs/heads/whack/readme"
  gh pr view whack/readme --json state --jq .state 2>/dev/null | grep -qx OPEN ||
    gh pr create --base "$branch" --head whack/readme --title 'scribble: refresh readme for recent changes' --body 'Sections written by people are unchanged.'
  exit 0
fi

# Someone may have pushed while this ran.
for attempt in 1 2 3; do
  if git push origin "HEAD:refs/heads/$branch"; then exit 0; fi
  git pull --rebase --quiet origin "$branch"
done
echo "::error::Could not push the README after three attempts."
exit 1
