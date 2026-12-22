# Decisions

One line each: decision, then reason.

- TypeScript 6.0 instead of 7: typescript-eslint does not support 7 yet.
- Kotlin through the Android Gradle Plugin's built-in support: no separate Kotlin plugin to keep in step.
- App name and ID live in `app.config.json`: the web app, Capacitor and Gradle all read it.
- `android:allowBackup="false"`: otherwise Android copies location history to the user's Google account, which breaks "everything stays on the phone".
- No `concurrency` group in the workflow: GitHub cancels waiting runs in a group, and runs must not cancel each other. "Latest" is instead always set to the highest version.
- The report job also has `actions: read`: it needs this to read the failed step's log.
- The build report reads GitHub's own job logs: GitHub has already masked secrets in them.
- Signing key made with the OpenSSL that comes with Git for Windows: Java is not on this PC and no extra library is needed.
- Both signing secrets missing means a test build, only one missing means a failed build: a half-finished setup should be noticed.
- `docs/SPEC-1.md` was copied by a script from the original message, not retyped.
- Map projection is always "vertical-perspective" instead of "globe": "globe" changes to a flat map when zoomed in, and the 3D layer would need two kinds of maths. One sphere at every zoom keeps the plane, the trail and the ground together.
- Each trail piece and each vehicle has its own origin, and matrices are multiplied in 64 bits: this removes shaking.
- The vehicle clears the depth buffer before it is drawn: enlarged on screen, it would otherwise sink into the ground.
- Licences checked on 2026-12-23. Satellite: s2cloudless_3857 is the 2016 layer, CC BY 4.0 (from the server's own capabilities file). Terrain: free with the credits in joerd's attribution.md. OpenFreeMap: offline downloads of at most 3,000 tiles and 50 MB with 4 parallel requests, credits required.
- No OpenFreeMap tiles are fetched during the GitHub build: its terms forbid automated collection except for downloads that a user starts. The world map in the app uses Natural Earth (public domain) for borders and labels.
- The emulator recorder test uses the release APK. It puts an unfinished journey into the database as root and uses the app's own "Tap to continue" path. So no test code is in the app.
- Deleted journeys stay hidden in the database for 30 days, then they are removed. That makes undo safe.
- After a pause or a phone restart the stored monotonic clock continues with an offset, so durations stay correct.
- A demo that is interrupted is finished with what it has. Only real journeys can continue.
- Terrain below sea level is drawn at 0 m: the sea floor in the height data would otherwise make holes in the sea.
- Empty satellite tiles (a tiny white PNG near Antarctica) are accepted as valid: the server sends them on purpose.
- When a detailed tile is missing, a part of a coarser one is cut out: vector shapes are clipped, heights are decoded first.
- The download of a part stops before 50 MB of OpenFreeMap data with room for tiles that are still on the way: the rest becomes a new part.
- On land and sea the trail is a map line on the ground, only planes use the 3D trail with a curtain.
- Arrival time of a flight counts the way before the approach at cruise speed or faster: the speed during climb would promise an arrival hours too late. It is labelled as estimated.
- A photo stamp uses no position older than one hour.
- The phone's own camera app is offered when the camera does not open, but not when the camera permission is refused: Android then refuses both.
- Backups are ZIP files with one JSON file for each journey and the photos: large collections do not have to fit into memory. A copy goes to Downloads, so it survives removing the app.
- Shared pictures hide everything within 1.5 km of the start and end, unless these are airports of a flight.
