#!/usr/bin/env bash
# Waits up to 45 minutes for the result of one build and prints it. Usage: bash scripts/wait-build.sh [commit]
cd "$(dirname "$0")/.." || exit 2
sha=$(git rev-parse "${1:-HEAD}")
for _ in $(seq 1 45); do
  if git fetch -q origin ci-logs 2> /dev/null && git show "origin/ci-logs:$sha/status.json" 2> /dev/null; then
    if git show "origin/ci-logs:$sha/status.json" | grep -q '"failedStep": null'; then exit 0; fi
    echo "--- end of log.txt"
    git show "origin/ci-logs:$sha/log.txt" | tail -60
    exit 1
  fi
  sleep 60
done
echo "No result for $sha after 45 minutes."
exit 2
