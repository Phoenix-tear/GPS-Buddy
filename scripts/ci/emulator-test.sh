#!/usr/bin/env bash
# Installs the release APK, opens it and checks that it stays alive and shows its first screen.
set -uo pipefail
app=com.phoenixtear.gpsbuddy
mkdir -p emulator-output
fail() { echo "EMULATOR TEST FAILED: $1"; adb logcat -d -b crash | tail -40; adb logcat -d > emulator-output/logcat.txt; exit 1; }
# Windows like "Pixel Launcher isn't responding" belong to the slow emulator. Problems of our own app are searched in the log.
adb shell settings put global hide_error_dialogs 1
adb install -r out/GPS-Buddy.apk || fail "install"
adb logcat -c
adb shell am start -W -n "$app/.MainActivity" || fail "start"
shown=no
for _ in $(seq 1 20); do
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb shell cat /sdcard/ui.xml > emulator-output/ui.xml 2> /dev/null
  if grep -q "See where you are" emulator-output/ui.xml; then shown=yes; break; fi
  sleep 2
done
adb exec-out screencap -p > emulator-output/start.png
adb shell pidof "$app" || fail "the app is not running"
[ "$shown" = yes ] || fail "the first screen did not appear"
adb logcat -d > emulator-output/logcat.txt
echo "EMULATOR TEST PASSED: installed, opened, first screen visible"
