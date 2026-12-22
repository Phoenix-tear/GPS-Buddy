#!/usr/bin/env bash
# Runs all emulator tests, also when one fails, and reports honestly.
failed=0
for name in test recorder app; do
  bash "scripts/ci/emulator-$name.sh" || { failed=1; echo "FAILED: emulator-$name.sh"; }
done
exit $failed
