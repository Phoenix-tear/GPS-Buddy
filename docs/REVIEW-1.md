# Separate review of sections B to L and P

A subagent that did not write the code read commit 10e82b6 on 2026-12-23. It found 2 critical, 12 serious and 11 minor problems.

| # | Finding | Result |
|---|---|---|
| 1 | Losing the web view's process killed the recording | Fixed, emulator test "web view killed" |
| 2 | Opening the app from its icon did not repair GPS after an automatic restart | Fixed in `MainActivity.onResume` |
| 3 | Android's back button was not connected | Fixed, browser test "back", emulator test |
| 4 | Photo without a journey could get an old position as current | Fixed: the age of the position is known |
| 5 | EXIF data and photo page ignored the age limit | Fixed, unit test |
| 6 | Demo photos looked real | Fixed: DEMO on the stamp, no place in the file, `FilesTest` |
| 7 | Notification and paused screen showed old values as current | Fixed, `EngineTest`, browser test "glance" |
| 8 | One failed photo stopped a restore | Fixed: counted, reported, tried again next time |
| 9 | "Not found" for everything made a map "ready" | Fixed, `MapsTest` |
| 10 | Wi-Fi without internet blocked the map | Fixed, `MapsTest` |
| 11 | Pause and continue of queued downloads | Fixed, `MapsTest` |
| 12 | A demo got stuck when Android rebuilt the screen | Fixed, `EngineTest` |
| 13 | A removed location permission trapped the user in a sheet | Fixed, browser test "record" |
| 14 | Estimated position could jump sideways | Fixed, unit test |
| 15 | Full storage could end the recorder | Fixed: errors are caught, the position is stored first |
| 16 | "Show where I am" never switched GPS off | Fixed |
| 17 | Wrong phone clock gave wrong ages | Fixed for ages. The running time on the screen still uses the phone clock, the saved duration does not |
| 18 | False gaps while standing still | Fixed |
| 19 | Setting without effect: map from the internet | Fixed: now a switch in Settings |
| 20 | Driving view disappeared in a tunnel | Fixed, browser test "glance" |
| 21 | Storage permission on Android 8 and 9 | Fixed |
| 22 | File names could get into the problem report | Fixed: paths are removed |
| 23 | Sharing a photo includes its place | A hint is shown |
| 24 | A damaged shared tile did not change other maps | Fixed, `MapsTest` |
| 25 | Emulator action was not pinned | Fixed: pinned, and the job can only read |
