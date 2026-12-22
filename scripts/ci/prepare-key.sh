#!/usr/bin/env bash
# Writes the signing key to a temporary file. Without the secrets it makes a throwaway key instead.
set -euo pipefail
store="$RUNNER_TEMP/signing.p12"
umask 077
if [ -n "${SIGNING_KEY_BASE64:-}" ] && [ -n "${SIGNING_PASSWORD:-}" ]; then
  printf '%s' "$SIGNING_KEY_BASE64" | tr -d ' \r\n' | base64 -d > "$store" || { echo "SIGNING_KEY_BASE64 is not valid base64."; exit 1; }
  keytool -list -keystore "$store" -storetype PKCS12 -storepass:env SIGNING_PASSWORD -alias gpsbuddy > /dev/null \
    || { echo "The key could not be opened. Check that both secrets were copied completely."; exit 1; }
  echo "signed=true" >> "$GITHUB_OUTPUT"
  echo "Using the real signing key."
elif [ -n "${SIGNING_KEY_BASE64:-}${SIGNING_PASSWORD:-}" ]; then
  echo "Only one of the two signing secrets is set. Both are needed."
  exit 1
else
  keytool -genkeypair -keystore "$store" -storetype PKCS12 -storepass temporary-test-key -alias gpsbuddy \
    -keyalg RSA -keysize 2048 -validity 30 -dname "CN=GPS Buddy TEST" 2> /dev/null
  echo "signed=false" >> "$GITHUB_OUTPUT"
  echo "Signing secrets are missing. Using a temporary key, so this is only a TEST BUILD."
fi
