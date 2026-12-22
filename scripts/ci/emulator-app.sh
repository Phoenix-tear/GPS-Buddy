#!/usr/bin/env bash
# Uses the release APK like a person: airplane mode, first launch, demo flight, photo with stamp, backup.
set -uo pipefail
app=com.phoenixtear.gpsbuddy
out=emulator-output
mkdir -p "$out"
results=$out/app.txt
: > "$results"
say() { echo "$1" | tee -a "$results"; }
shot() { adb exec-out screencap -p > "$out/app-$1.png"; }
fail() { say "FAILED: $1"; shot failed; cp "$out/ui.xml" "$out/app-failed.xml" 2> /dev/null; adb logcat -d | grep -E "GpsBuddy|AndroidRuntime|Capacitor|chromium" | tail -60; exit 1; }
screen() { adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb shell cat /sdcard/ui.xml > "$out/ui.xml" 2> /dev/null; }
# Finds text on the screen, waits for it if needed. Prints the middle of it.
find_text() {
  for _ in $(seq 1 "${2:-15}"); do
    screen
    at=$(python3 - "$out/ui.xml" "$1" <<'P'
import re, sys
try: xml = open(sys.argv[1], encoding='utf8').read()
except OSError: sys.exit()
for node in re.findall(r'<node [^>]*>', xml):
    a = dict(re.findall(r'([\w-]+)="([^"]*)"', node))
    if re.search(sys.argv[2], a.get('text', '')) or re.search(sys.argv[2], a.get('content-desc', '')):
        x0, y0, x1, y1 = map(int, re.findall(r'-?\d+', a['bounds']))
        if x1 > x0 and y1 > y0:
            print((x0 + x1) // 2, (y0 + y1) // 2)
            break
P
)
    [ -n "$at" ] && { echo "$at"; return 0; }
    sleep 1
  done
  return 1
}
tap() { local at; at=$(find_text "$1" "${2:-15}") || fail "\"$1\" is not on the screen"; adb shell input tap $at; sleep 1; }

# Checks the newest two photos: "demo" must have no place, "real" must have the place, altitude and speed of the emulated GPS.
photos_checked() {
  rm -rf "$out/photos"; mkdir -p "$out/photos"
  for f in $(adb shell 'cd "/sdcard/Pictures/GPS Buddy" && ls -t *.jpg | head -2' | tr -d '\r'); do adb pull "/sdcard/Pictures/GPS Buddy/$f" "$out/photos/" > /dev/null; done
  python3 - "$out/photos" "$1" > "$out/exif.txt" 2>&1 <<'P'
import glob, sys
from PIL import Image
files = sorted(glob.glob(sys.argv[1] + '/*.jpg'))
assert len(files) == 2 and open(files[0], 'rb').read() != open(files[1], 'rb').read(), files
for f in files:
    im = Image.open(f); e = im.getexif(); g = e.get_ifd(0x8825); x = e.get_ifd(0x8769)
    kind = 'clean' if 'clean' in f else 'stamped'
    if sys.argv[2] == 'demo':
        assert 2 not in g and 13 not in g, dict(g)
        print(f"demo photo, {kind}: {im.size[0]}x{im.size[1]}, no place in the file, time {x[0x9003]}")
    else:
        dms = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
        lat, lon = dms(g[2]), dms(g[4])
        print(f"real photo, {kind}: {im.size[0]}x{im.size[1]}, altitude {float(g[6]):.0f} m, speed {float(g[13]):.0f} {g[12]}, time {x[0x9003]}, right place: {abs(lat - 15) < 0.1 and 70 < lon < 71}")
        assert abs(lat - 15) < 0.1 and 70 < lon < 71 and g[12] == 'K' and float(g[6]) > 0
P
  local ok=$?
  tee -a "$results" < "$out/exif.txt"
  return $ok
}

adb shell pm clear $app > /dev/null
adb shell pm grant $app android.permission.CAMERA
adb shell cmd connectivity airplane-mode enable; sleep 3
adb logcat -c
adb shell am start -W -n $app/.MainActivity > /dev/null
tap '^Next$' 40
tap '^Next$'
shot welcome
tap '^Go to the map$'
find_text '^Start$' > /dev/null || fail "the map screen did not open"
sleep 15; shot globe-airplane-mode
say "ok: first launch in airplane mode shows the globe"

tap '^Try it with a demo journey$'
tap 'Delhi to Leh'
find_text '^DEMO$' 30 > /dev/null || fail "the demo did not start"
sleep 25; shot demo
altitude() { screen; python3 - "$out/ui.xml" <<'P'
import re, sys
t = re.findall(r'text="([^"]*)"', open(sys.argv[1], encoding='utf8').read())
print(next((re.sub(r'\D', '', b) for a, b in zip(t, t[1:]) if a == 'Altitude' and re.search(r'\d', b)), ''))
P
}
a=$(altitude); sleep 10; b=$(altitude)
say "altitude on the screen: $a m, 10 s later $b m"
{ [ -n "$a" ] && [ -n "$b" ] && [ "$a" != "$b" ]; } || fail "the altitude does not change"
say "ok: demo flight runs in airplane mode"

tap '^Photo$'
sleep 8; shot camera
tap 'Take a photo'
for _ in $(seq 1 30); do n=$(adb shell 'ls "/sdcard/Pictures/GPS Buddy" 2>/dev/null' | grep -c jpg); [ "$n" -ge 2 ] && break; sleep 1; done
shot photo
[ "$n" -ge 2 ] || fail "$n photos in the gallery instead of 2"
photos_checked demo || fail "EXIF data of the demo photo"
say "ok: stamped and clean photo in the gallery, and the demo left no false place in them"
adb pull "$(adb shell 'ls "/sdcard/Pictures/GPS Buddy/"*.jpg' | grep -v clean | head -1 | tr -d '\r')" "$out/app-stamped.jpg" > /dev/null 2>&1

tap 'Close the camera'
tap '^Stop$'
tap '^Finish and save$'
tap '^Look at it$' 30
sleep 12; shot journey
say "ok: demo journey saved and opened"
adb shell input keyevent KEYCODE_BACK; sleep 2
find_text '^Demo journeys' > /dev/null || fail "the back button did not return to the list"
say "ok: Android's back button closes the page"

# A real journey with the emulated GPS chip, started like a person does it.
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant $app android.permission.$p; done
adb shell cmd location set-location-enabled true
( i=0; while true; do adb emu geo fix "$(awk "BEGIN{print 70 + $i * 0.0003}")" 15.0 120 9 40 > /dev/null 2>&1; i=$((i + 1)); sleep 1; done ) &
feeder=$!
trap 'kill $feeder 2> /dev/null' EXIT
tap '^Map$'
tap '^Train$'
tap '^Start$'
find_text '^Pause$' 30 > /dev/null || fail "the real journey did not start"
sleep 20; shot real-journey
v=$(altitude); say "real journey, altitude on the screen: $v m"
[ -n "$v" ] || fail "no altitude in the real journey"
tap '^Photo$'; sleep 6
tap 'Take a photo'
for _ in $(seq 1 30); do n=$(adb shell 'ls "/sdcard/Pictures/GPS Buddy" 2>/dev/null' | grep -c jpg); [ "$n" -ge 4 ] && break; sleep 1; done
photos_checked real || fail "EXIF data of the real photo"
say "ok: photo of a real journey with place, altitude and speed in its EXIF data"
tap 'Close the camera'
tap '^Stop$'
tap '^Finish and save$'
tap '^Look at it$' 30
sleep 6; shot real-saved
adb shell input keyevent KEYCODE_BACK; sleep 2
kill $feeder 2> /dev/null
tap '^Settings$'
for _ in 1 2 3 4; do adb shell input swipe 300 1200 300 300 300; sleep 1; done
tap 'Back up everything' 25
sleep 8; shot backup
n=$(adb shell 'ls "/sdcard/Download/GPS Buddy" 2>/dev/null' | grep -c zip)
[ "$n" -ge 1 ] || fail "no backup in Downloads"
adb pull "/sdcard/Download/GPS Buddy" "$out/backup" > /dev/null
unzip -l "$out"/backup/*.zip | tail -8 | tee -a "$results"
unzip -tq "$out"/backup/*.zip | tee -a "$results" || fail "the backup file is damaged"
rm -rf "$out/backup" "$out/photos"
adb shell cmd connectivity airplane-mode disable
crash=$(adb logcat -d -b crash | grep -c "$app")
[ "$crash" = 0 ] || fail "the app crashed"
say "PASSED: app tests in airplane mode"
