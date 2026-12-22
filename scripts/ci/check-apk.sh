#!/usr/bin/env bash
# Verifies the APK signature and, for real builds, that the certificate is the one in docs/SIGNING.md.
set -euo pipefail
apksigner=$(find "$ANDROID_HOME/build-tools" -maxdepth 2 -name apksigner | sort -V | tail -1)
mkdir -p out
cp android/app/build/outputs/apk/release/app-release.apk out/GPS-Buddy.apk
certs=$("$apksigner" verify --verbose --print-certs out/GPS-Buddy.apk)
echo "$certs" | grep -E 'Verifi|certificate (DN|SHA-256)'
actual=$(echo "$certs" | sed -n 's/.*certificate SHA-256 digest: *//p' | sort -u)
expected=$(grep -oE '[0-9a-f]{64}' docs/SIGNING.md | head -1)
if [ "$SIGNED" = true ] && [ "$actual" != "$expected" ]; then
  echo "WRONG KEY. Expected $expected but the APK has $actual"
  exit 1
fi
(cd out && sha256sum GPS-Buddy.apk > GPS-Buddy.apk.sha256 && cat GPS-Buddy.apk.sha256)
size=$(stat -c %s out/GPS-Buddy.apk)
echo "APK size: $((size / 1024 / 1024)) MB"
[ "$size" -lt $((100 * 1024 * 1024)) ] || { echo "The APK is over 100 MB."; exit 1; }
