#!/usr/bin/env bash
# Creates the one and only signing key for the app. Refuses to run if a key already exists.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -e signing ] && [ -n "$(ls -A signing)" ]; then
  echo "A signing folder with files already exists. Refusing to create a second key." >&2
  exit 1
fi
mkdir -p signing
openssl rand -hex 32 | tr -d '\r\n' > signing/password.txt
MSYS2_ARG_CONV_EXCL='/CN' openssl req -x509 -newkey rsa:4096 -sha256 -days 10957 \
  -subj "/CN=GPS Buddy" -keyout signing/key.tmp.pem -out signing/cert.pem \
  -passout file:signing/password.txt 2>/dev/null
cp signing/password.txt signing/password2.txt
openssl pkcs12 -export -name gpsbuddy -inkey signing/key.tmp.pem -in signing/cert.pem \
  -passin file:signing/password.txt -passout file:signing/password2.txt -out signing/gps-buddy.p12
rm -f signing/key.tmp.pem signing/password2.txt
base64 -w0 signing/gps-buddy.p12 | tr -d '\r\n' > signing/key.base64.txt
openssl x509 -in signing/cert.pem -noout -fingerprint -sha256 | sed 's/.*=//; s/://g' | tr 'A-F' 'a-f'
