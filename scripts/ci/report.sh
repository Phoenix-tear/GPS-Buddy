#!/usr/bin/env bash
# Pushes the build result to the ci-logs branch, so it can be read with plain git.
set -euo pipefail
node scripts/ci/report.mjs "$RUNNER_TEMP/report"
logs="$RUNNER_TEMP/ci-logs"
# Emulator screenshots, so they can be looked at without a GitHub login.
for shot in emulator-output/*.png; do
  if [ -s "$shot" ]; then cp "$shot" "$RUNNER_TEMP/report/emulator-$(basename "$shot")"; fi
done
for text in recorder app; do
  if [ -s "emulator-output/$text.txt" ]; then cp "emulator-output/$text.txt" "$RUNNER_TEMP/report/emulator-$text.txt"; fi
done
if [ -s emulator-output/app-stamped.jpg ]; then cp emulator-output/app-stamped.jpg "$RUNNER_TEMP/report/emulator-app-stamped.jpg"; fi
for attempt in 1 2 3 4 5 6; do
  rm -rf "$logs"
  git worktree prune
  if git fetch --depth=1 origin ci-logs 2> /dev/null; then
    git worktree add --force --detach "$logs" FETCH_HEAD
  else
    git worktree add --force --detach "$logs" HEAD
    git -C "$logs" checkout --orphan ci-logs-new
    git -C "$logs" rm -rfq .
  fi
  mkdir -p "$logs/$GITHUB_SHA"
  cp "$RUNNER_TEMP"/report/* "$logs/$GITHUB_SHA/"
  git -C "$logs" add .
  git -C "$logs" -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -qm "Build $GITHUB_RUN_NUMBER"
  if git -C "$logs" push origin HEAD:refs/heads/ci-logs; then exit 0; fi
  # Another build pushed at the same moment. Start again from its version.
  git branch -D ci-logs-new 2> /dev/null || true
  sleep $((attempt * 4))
done
echo "Could not push the report."
exit 1
