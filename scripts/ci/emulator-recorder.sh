#!/usr/bin/env bash
# Tests background recording with the release APK on an emulator: screen off, app swiped away, process killed, journey continued.
# The emulator image allows root, so the script can read the app's database. The app itself contains no test code.
set -uo pipefail
app=com.phoenixtear.gpsbuddy
db=/data/data/$app/databases/gps-buddy.db
id=11111111-2222-4333-8444-555555555555
out=emulator-output
mkdir -p "$out"
feeder=
results=$out/recorder.txt
: > "$results"
say() { echo "$1" | tee -a "$results"; }
sql() { adb shell "sqlite3 $db \"$1\"" | tr -d '\r'; }
points() { sql "SELECT COUNT(*) FROM point WHERE journey_id='$id'"; }
shot() { adb exec-out screencap -p > "$out/$1.png"; }
finish() { [ -n "$feeder" ] && kill "$feeder" 2> /dev/null; }
trap finish EXIT
fail() {
  say "FAILED: $1"
  shot recorder-failed
  adb logcat -d -s GpsBuddy AndroidRuntime ActivityManager | tail -60
  adb logcat -d > "$out/recorder-logcat.txt"
  exit 1
}
grows() { # name, seconds
  local a b
  a=$(points); sleep "$2"; b=$(points)
  [ "${b:-0}" -ge $(( ${a:-0} + $2 / 4 )) ] || fail "$1: $a points, $2 s later $b"
  say "ok: $1 ($a -> $b points in $2 s)"
}

adb root > /dev/null; sleep 3; adb wait-for-device
adb shell pm grant $app android.permission.ACCESS_FINE_LOCATION
adb shell pm grant $app android.permission.ACCESS_COARSE_LOCATION
adb shell pm grant $app android.permission.POST_NOTIFICATIONS
adb shell cmd location set-location-enabled true
adb logcat -c

# A slow drive to the east, one position each second. Invented places in the sea.
( i=0; while true; do adb emu geo fix "$(awk "BEGIN{print 70 + $i * 0.0003}")" 15.0 120 9 40 > /dev/null 2>&1; i=$((i + 1)); sleep 1; done ) &
feeder=$!

adb shell am start -W -n $app/.MainActivity > /dev/null
for _ in $(seq 1 15); do [ -n "$(sql 'SELECT name FROM sqlite_master WHERE name='"'journey'")" ] && break; sleep 2; done
now=$(($(date +%s) * 1000))
sql "INSERT INTO journey (id, mode, status, started_at_utc, start_zone, stats, boot_count, created_at, updated_at) VALUES ('$id','car','recording',$now,'UTC','{}',(SELECT 0),$now,$now)"
[ "$(sql 'SELECT COUNT(*) FROM journey')" = 1 ] || fail "preparing the unfinished journey"

continue_journey() { adb shell am start -W -n $app/.MainActivity -a $app.CONTINUE > /dev/null; }
continue_journey
sleep 10
grows "app open" 16
# Only the list of active locks. The same command also prints a history of old ones.
awake() { adb shell dumpsys power | grep -q "PARTIAL_WAKE_LOCK.*'gpsbuddy:recording'"; }
awake || fail "no wake lock while recording"
adb shell cmd statusbar expand-notifications; sleep 2; shot recorder-notification; adb shell cmd statusbar collapse

adb shell input keyevent KEYCODE_SLEEP; sleep 5
adb shell dumpsys power | grep -q "mWakefulness=Awake" && fail "the screen is still on"
grows "screen off" 40
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; sleep 2

# Android may take away the web view's own process. The recording must not notice.
main=$(adb shell pidof $app | tr -d '\r')
drawer=$(adb shell ps -A -o PID,NAME | grep -i "webview.*sandboxed" | awk '{print $1}' | tail -1)
[ -n "$drawer" ] || fail "the process of the web view was not found"
adb shell kill -9 "$drawer"; sleep 6
[ "$(adb shell pidof $app | tr -d '\r')" = "$main" ] || fail "the app died together with its web view"
grows "web view killed" 20
shot recorder-new-screen

tasks() { adb shell dumpsys activity recents | grep -c "Task{.*$app"; }
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell input keyevent KEYCODE_APP_SWITCH; sleep 3; shot recorder-recents
size=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); w=${size%x*}; h=${size#*x}
# The first touch may only close a one-time tip of Android. The finger moves in small steps, like a real one.
for t in 1 2 3 4; do
  x=$((w / 2)); y=$((h * 6 / 10))
  adb shell "input motionevent DOWN $x $y; for k in 1 2 3 4 5 6 7 8; do input motionevent MOVE $x \$(($y - k * $h / 16)); done; input motionevent UP $x $((y - h / 2))"; sleep 3
  [ "$(tasks)" = 0 ] && { say "ok: swiped away by touch, try $t"; break; }
done
if [ "$(tasks)" != 0 ]; then
  # What Android itself does at the end of the swipe.
  task=$(adb shell dumpsys activity recents | grep -oE "Task\{[^}]*#[0-9]+[^}]*$app" | grep -oE "#[0-9]+" | head -1 | tr -d '#')
  say "the touch gesture did not work on this emulator, removing task $task with Android's own command"
  adb shell am stack remove "$task"; sleep 3
fi
[ "$(tasks)" = 0 ] || fail "swiping the app away did not remove it"
grows "swiped away" 30

old=$(adb shell pidof $app | tr -d '\r')
before=$(points)
adb shell kill -9 "$old"
say "ok: process $old killed at $before points"
sleep 75
new=$(adb shell pidof $app | tr -d '\r')
after=$(points)
if [ "$after" -gt $((before + 5)) ]; then
  say "ok: Android restarted the recording by itself ($before -> $after points)"
else
  adb shell dumpsys notification --noredact | grep -q "Tap to continue your journey" || fail "after the kill (process ${new:-none}) there are $after points and no notification asks to continue"
  say "ok: Android gave no positions after the kill, and the notification asks to tap"
fi
adb shell cmd statusbar expand-notifications; sleep 2; shot recorder-after-kill; adb shell cmd statusbar collapse
continue_journey
sleep 8
grows "continued after the kill" 20
[ "$(sql 'SELECT COUNT(*) FROM journey')" = 1 ] || fail "there is more than one journey"
[ "$(sql "SELECT COUNT(*) FROM event WHERE type='service_restart'")" -ge 1 ] || fail "the restart was not noted"
say "events: $(sql 'SELECT type FROM event ORDER BY id' | tr '\n' ' ')"

adb shell am start-foreground-service -n $app/.record.RecorderService -a $app.STOP > /dev/null; sleep 4
[ "$(sql "SELECT status FROM journey WHERE id='$id'")" = finished ] || fail "the journey was not finished by Stop"
awake && fail "the wake lock is still held"
say "ok: stopped, saved, and the wake lock is released"
say "stats: $(sql 'SELECT stats FROM journey')"
say "PASSED: recorder tests"
