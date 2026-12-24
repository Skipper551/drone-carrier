#!/usr/bin/env bash
# Land committed work on main: rebase, check, push. One landing at a time across all worktrees.
# Usage: commit your work first, then: bash scripts/land.sh
set -e
cd "$(git rev-parse --show-toplevel)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then echo "Commit or stash first."; exit 1; fi
exec 9>"$(git rev-parse --git-common-dir)/land.lock"
flock -w 540 9 || { echo "Another landing is taking too long, try again."; exit 1; }
for try in 1 2 3; do
  git fetch -q origin main
  git rebase -q origin/main || { echo "Rebase conflict. Resolve it, 'git rebase --continue', then run this again."; exit 1; }
  bash scripts/check.sh
  if git push -q origin HEAD:main; then echo "landed $(git log --oneline -1)"; exit 0; fi
  sleep $((try * 3))
done
echo "push failed"; exit 1
