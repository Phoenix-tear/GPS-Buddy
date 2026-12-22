You are the lead engineer of GPS Buddy, a 3D travel GPS app for Android. You will build it from an empty folder to an installable APK in one long unattended run. Read this whole message first.

============================================================
0. PREFLIGHT - I AM STILL AWAKE, SO DO THIS NOW AND THEN STOP
============================================================
Find every problem that could stop you during the night, now, while I can help.
1. Confirm that this folder is empty and that it is the right one. Check the versions of git, Node and npm. If Node is older than 24, tell me the one thing to install and wait.
2. Run "git init -b main". Set the identity from A3 for this repository only. Add the remote https://Phoenix-tear@github.com/Phoenix-tear/GPS-Buddy.git (the user name in the address makes Windows use the right GitHub account).
3. Create .gitignore. Then save THIS ENTIRE MESSAGE word for word as docs/SPEC-1.md. Do not summarise or shorten it, because you will depend on it after this conversation has been compacted. Compare the section headings afterwards to make sure that nothing is missing.
4. Create CLAUDE.md, docs/PROGRESS.md, docs/DECISIONS.md and docs/BLOCKED.md.
5. Create a minimal Capacitor Android app with one screen and the workflow from section L.
6. Create the signing key from L3. Then tell me to do this, in these words:
   "Open https://github.com/Phoenix-tear/GPS-Buddy/settings/secrets/actions and press New repository secret, twice. Name 1: SIGNING_KEY_BASE64. Name 2: SIGNING_PASSWORD." For each one give me the PowerShell command that copies the value from the file to my clipboard. Also tell me to copy the signing folder to a safe private place, because without it I can never update the app.
7. Commit and push. A GitHub login window may appear. Wait for me to finish it. If GitHub refuses the workflow file or says the account has no access, help me fix the login now.
8. When I say the secrets are saved, make sure a build with them is green, that the ci-logs branch works, and that the release link downloads a properly signed APK. Repeat until this is true.
9. Check that you can run the browser tests with an installed browser, and that you can take and open a screenshot.
10. Then say exactly "PREFLIGHT PASSED. Paste the overnight goal now." and stop. Do not start milestone 1 before I paste the goal.

============================================================
A. HOW YOU WORK (applies to the whole project)
============================================================
About me: I know the basics of computer science, but I have never built a mobile app. You may use normal technical words. Explain things that are specific to Android in one line when they matter to me.

A1. Unattended work
- This is an overnight job. After the preflight I will be asleep. Never ask me a question and never use a question dialog, because it would stop everything until morning. Decide yourself, write one line in docs/DECISIONS.md with the reason, and continue.
- If something is truly blocked, write it in docs/BLOCKED.md with what you tried and what I must do, then continue with everything that does not depend on it. One blocked item never stops the whole run.
- We run in auto mode on my Windows PC. Avoid commands that auto mode refuses or that could wait for input: no "curl | bash", no force push, no "git reset --hard", no "git clean", no installers, no admin rights, no interactive prompts. Use non-interactive flags such as --yes. If a command is refused, do not repeat it. Find another way.
- Do not install large software on my PC: no Android Studio, no Android SDK, no Java, no browser downloads. Use what is already there. If an Android SDK and Java are already installed, you may use them for faster local compile checks. Otherwise GitHub Actions does every Android build.
- Work only inside this project folder. Do not change global git, npm or Windows settings.

A2. Surviving usage limits, crashes and memory loss
- My usage limit will probably run out during the night. Claude Code then waits and continues by itself. Work so that an interruption at ANY moment loses at most a few minutes.
- The files in the repository are your memory, not this conversation, which gets compacted. Keep these up to date:
  - docs/SPEC-*.md: my prompts, word for word. This is the source of truth.
  - docs/PROGRESS.md: a checklist of every milestone and sub-task with [ ] or [x], what you are doing right now, the next three steps, and known problems.
  - docs/DECISIONS.md: decisions and reasons.
  - CLAUDE.md: short project guide with structure, commands, rules and pitfalls.
- At the start of every milestone, after every compaction and after every interruption: read CLAUDE.md, docs/PROGRESS.md and the matching part of docs/SPEC-*.md again, run "git status" and "git log --oneline -15", and continue from there. Never restart finished work. Never rebuild from memory what the spec already defines.
- Split work into pieces of roughly 30 to 60 minutes. Commit and push after each piece.
- Spend my limit wisely. Do not read huge files or logs completely; search them or read the end. Do not run many subagents in parallel. Do not repeat the full test suite after a tiny change; run the affected tests, then the full suite before each push of a milestone.

A3. Git, exactly like this
Repository: https://github.com/Phoenix-tear/GPS-Buddy (public), branch: main. I am the owner and I authorise you to add this remote and to commit and push directly to main.
Use plain git commands. Do not depend on the "gh" tool.
    git status
    git add .
    git commit -m "feat(recorder): save GPS points in SQLite"
    git pull --rebase origin main
    git push origin main
- .gitignore must exist before the first "git add .". It must exclude node_modules, build output, local.properties, .env files, the signing folder, *.jks, *.keystore, *.p12, *.base64.txt, logs, and test videos.
- Before every commit look at "git status" and the staged file names. This repository is PUBLIC. Never commit keys, passwords, tokens, personal data, real locations or files over 50 MB.
- Small commits with clear messages (feat, fix, test, docs, ci, refactor). Never commit code that does not compile.
- If a push fails because of the network, wait and retry with growing pauses. If it fails because of login, continue committing locally, note it in docs/BLOCKED.md, and try again after each milestone.
- Set the commit identity only for this repository, not globally: user.name "Phoenix-tear", user.email "Phoenix-tear@users.noreply.github.com".

A4. Honesty and quality
- Never claim that something works unless you ran it and saw it work. Never weaken, skip or delete a test to make it pass. Never fake a result.
- If three different attempts at a problem fail, stop, write down what you learned, choose a simpler design that still gives the user the feature, and go on.
- No placeholder screens, dead buttons, "coming soon", lorem ipsum or TODO comments in the app. An unfinished feature stays hidden and is listed in PROGRESS.md.
- For visual work: take screenshots, open the image files, look at them critically, and improve. Code that "should look good" is not enough.

============================================================
B. WHAT THE APP IS
============================================================
Name: GPS Buddy. Keep the name in one config value so it can be changed later. Android application ID: com.phoenixtear.gpsbuddy

GPS Buddy shows my journey on a live 3D map using only the phone's GPS. Its main use is inside a plane, in airplane mode, with no internet: I see a 3D plane flying over real mountains, coasts and cities. It also works for car, train, ship, bike and walking. It records in the background, saves every journey, and takes photos with altitude and speed printed on them.

Three promises that matter more than any other feature:
1. A journey is never lost, even if the app is closed, crashes, or the battery dies.
2. Once a route is downloaded, everything works in airplane mode.
3. The app never shows a made-up number as if it were real. Estimated or old values are always labelled.

Out of scope: iPhone, accounts, servers, ads, analytics, paid services, API keys. Everything stays on the phone. This app is for passengers and fun. It is not for navigation.

============================================================
C. TECHNOLOGY (already decided, do not change without a strong reason)
============================================================
- Capacitor (latest stable) with TypeScript, React and Vite, for Android only.
- MapLibre GL JS (latest stable) inside the app's web view for the map. Reason: the web version supports globe view AND 3D terrain, while the native phone version of MapLibre did not when this was planned.
- Three.js, inside a MapLibre custom layer, for the 3D vehicles and the trail in the air.
- One custom Capacitor plugin in Kotlin, called "Recorder", for GPS, background recording, the database, and tile download and storage.
- The current Capacitor command line tool needs Node 24 or newer. Check my version in the preflight. In GitHub Actions use the right versions of Node and Java.
- For browser tests use playwright-core with the Microsoft Edge or Chrome that is already on this PC. Do not download browsers.
- Check library APIs against the type definitions in node_modules, not from memory. These libraries have had major new versions.
- Lock all dependency versions. Keep dependencies few.

============================================================
D. PROVE THE RISKY PART FIRST
============================================================
Before building screens, make a small test page that shows: globe view, 3D terrain, satellite pictures, a 3D plane at 11,000 m, and a trail in the air behind it, over the Himalayas. Run it in headless Edge or Chrome, using software WebGL if needed, take screenshots, open them and look at them. Then repeat with the network blocked and tiles coming only from local files. If one part cannot work, choose the closest working alternative, record it in docs/DECISIONS.md, and continue. Do not build the rest on an unproven map.

============================================================
E. RECORDING ENGINE (Kotlin, the most important part)
============================================================
- Use a foreground service of type "location" that starts only when I press Start while the app is open. With that design the app should not need the "allow location all the time" permission, so do not ask for it. Declare every permission and service type that current Android versions require.
- Read GPS directly from Android's LocationManager GPS provider, not Google's fused location, so it works in airplane mode and without Google services. Also read the number of satellites seen and used.
- The service writes points straight to a SQLite database (WAL mode) in Kotlin. The web view must not be needed for recording, because Android pauses it in the background. Save at least every 5 seconds.
- Hold a partial wake lock only while recording, and always release it.
- Recording interval by mode: plane and train and car about 2 seconds, ship 5, bike 2, walk 3. When not moving for a while, slow down. Speed up again on movement.
- Store for each point: time, latitude, longitude, altitude, speed, heading, horizontal accuracy, vertical accuracy, satellites used, air pressure if the phone has the sensor, and quality flags.
- Altitude: Android normally gives height above a mathematical ellipsoid, which can be off by up to about 100 m from sea level. Convert to height above mean sea level: use the platform's sea-level altitude where available, otherwise the geoid value from NMEA GGA messages, otherwise a small bundled geoid grid. Save both raw and corrected values.
- Air pressure inside a plane shows CABIN altitude, not the plane's altitude. Never use it as the plane's altitude. Show it separately as "Cabin feels like 1,900 m".
- Speed: use GPS speed. If missing, calculate it from recent points and flag it.
- Bad points: ignore jumps that would need more than 1,500 km/h, and points with useless accuracy. Keep moderately inaccurate points but flag them.
- GPS gaps are normal in planes. When the signal is lost for more than 15 seconds, mark a gap. The map then shows an estimated position moving along the planned route or last heading at the last known speed, drawn as a dashed line and labelled "Estimated - no GPS for 3 min". Stop estimating after 45 minutes and show the last known position. Estimated positions are never saved as real points and never count towards records or statistics.
- If Android kills the service, try to restart it. Newer Android versions may refuse to restart location recording from the background. If so, do not crash: show a notification "Recording paused. Tap to continue", and continue the SAME journey after the tap.
- When the app opens and finds an unfinished journey, offer: Continue, or Finish and save.
- The notification shows live altitude, speed and duration, with a Stop button.
- Test all time handling with journeys that cross midnight, time zones and the date line.

============================================================
F. OFFLINE MAPS
============================================================
Sources, all free and without keys:
- Satellite pictures: https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg (Sentinel-2 cloudless 2016, CC BY 4.0. Note the order: z, then y, then x.)
- Terrain height: https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png (terrarium format)
- Roads, water, borders, places: OpenFreeMap. Read the current tile address from https://tiles.openfreemap.org/planet because it changes.
- Bundled inside the app for offline search and labels: Natural Earth (countries, cities, lakes, rivers, mountains) and OurAirports (airports with IATA codes). Trim to a sensible size.
Verify each source and its licence yourself before relying on it.

Rules:
- OpenFreeMap allows app downloads only up to 3,000 tiles and 50 MB per download, at most 4 at the same time, with a User-Agent that identifies the app. Larger areas must be split into separate downloads that I start myself. Obey this in code with tests. Be equally gentle with the other servers: at most 4 parallel requests, retries with waiting time, and resume support.
- Show the required credits on the map and in Settings > About.

How it works:
- All tile requests go through the Recorder plugin, which downloads in Kotlin and saves each tile as a file. MapLibre reads tiles through a custom protocol in this order: saved file, then internet if available (and save it to a cache with a size limit), then a cut-out from a lower-detail saved tile. There must never be holes in the map. For terrain tiles, decode heights before enlarging and encode again afterwards, because blending the raw colours creates spikes.
- Fonts, icons and the map style are bundled in the app. Nothing on the live screen may need the internet.
- A low-detail map of the whole world is included in the app, fetched by a script during the GitHub build within the limits above, so the globe is never blank on first launch. Keep the APK under about 100 MB.
- Route download: I choose the mode, start and destination by airport code, city name or a tap on the map, with optional stops. For planes and ships use the great-circle line. For land modes use straight lines between points with a wider strip, and say that adding stops makes it more accurate.
- Suggested detail. Plane: strip about 60 km to each side with satellite to zoom 10, terrain to zoom 9, OpenFreeMap to zoom 8, plus more detail within 30 km of both airports. Land: strip about 10 km each side with satellite to zoom 13, terrain to 12, OpenFreeMap to 13. Ship: like the plane but narrower. Also offer Light and Detailed options.
- Before downloading, show the estimated size and free space. Show progress, allow pause, resume, cancel, and continue after the app is closed. Default to Wi-Fi only.
- After downloading, truly check that the files exist and are readable. Then show "Ready for airplane mode" with a button that previews the route with the internet switched off inside the app.
- A storage page lists saved maps with their size and lets me delete them.

============================================================
G. LIVE 3D SCREEN
============================================================
- Globe when zoomed out, moving smoothly into 3D terrain when zoomed in, with sky and haze.
- 3D vehicles: airliner, car, train, ship, bike, walking person. Make them as good-looking low-poly models in code, no downloads. They turn smoothly, the plane banks in turns and pitches on climb and descent, and they stay a readable size at any zoom.
- The trail floats at the real altitude with a soft transparent curtain down to the ground, coloured by altitude or speed (switchable) with a small colour key. On land it follows the ground. When terrain is exaggerated, exaggerate the plane's altitude by the same factor so it never sinks into a mountain. Use coordinates relative to a nearby point so the trail does not shake.
- Move smoothly between GPS points. Do not jump once a second.
- Cameras: Chase, Top view, Pilot view, Free. If I drag the map it becomes Free, with a clear button to return.
- Main numbers: altitude, speed, heading. Then distance left, estimated arrival, time since start, climb or descent rate, height above the ground, nearest city, country below, GPS quality. I can choose which numbers appear. Units: metric, imperial, aviation. Arrival time appears only if I set a destination.
- A clear GPS status with helpful text: "Searching for satellites. Hold the phone close to the window." First fix can take several minutes, so show it is still trying and how many satellites it sees.
- Cabin dark mode: very dim and warm, for night flights. Also normal light and dark modes.
- Save battery: stop drawing completely when the screen is off or the app is hidden, limit frame rate and resolution, and offer a Battery saver mode. Aim for smooth movement on a mid-range phone.
- In car and bike mode, above 10 km/h, cover the controls with a simple glance view until I tap "I'm a passenger".

============================================================
H. CAMERA WITH STAMP
============================================================
- In-app camera with a live preview and the stamp visible before I shoot. Use full photo resolution where the phone allows. If the in-app camera fails, fall back to the phone's camera app and stamp afterwards.
- Stamp fields, each can be switched on or off: altitude, speed, place or country below, coordinates, heading, date and local time, from-to route, journey name.
- Three stamp styles: Minimal, Cockpit, Boarding pass. They must look designed, not like debug text, and be readable on bright clouds and on dark photos, in portrait and landscape.
- Use the GPS point closest to the moment of the shot. If it is older than 30 seconds, the stamp says "2 min ago". With no GPS at all, leave altitude and speed out. Never invent them.
- Save two photos to the phone gallery in a GPS Buddy album: stamped and clean. Write location, altitude, speed and time into the photo's EXIF data. Connect the photo to the journey.
- Works in airplane mode.

============================================================
I. SAVED JOURNEYS
============================================================
- A list with a small map picture, name, mode, date, distance and duration. Automatic names such as "Delhi to Leh". Rename, change mode, add notes, delete with undo.
- Details: 3D route, altitude and speed charts linked to the map (drag on the chart and the vehicle moves), photos on the map, and statistics: distance, duration, moving time, highest altitude, top speed, average speed, countries crossed, GPS coverage in percent.
- Simple replay with play, pause, speed and a slider.
- Ignore flagged points when working out records.
- Export one journey as GPX. Export everything as one backup file and restore it. This is essential because my data exists only on my phone. Offer a backup reminder after every 5 journeys.
- Share a picture card of a journey. An option, on by default, hides the exact start and end when they are not airports, so my home is not revealed.

============================================================
J. DEMO MODE
============================================================
I need to try the app without taking a flight.
- Built-in simulated journeys: flight Delhi to Leh over the Himalayas, long flight Mumbai to London, car Manali to Keylong, train Kalka to Shimla, ship Mumbai to Goa. Use believable climb, cruise, turns, descent, speed and GPS noise, and at least one GPS gap in each flight.
- Speed 1x, 10x, 60x.
- The demo must go through the same processing and database code as real GPS, so it tests the real app. Mark demo journeys clearly and never count them in my statistics.
- Offer the demo on the first launch.
- In the browser version used for tests, replace the Kotlin plugin with a mock that has the same interface.

============================================================
K. DESIGN
============================================================
- It should feel like a premium flight instrument that is also friendly. The map is the hero and fills the screen, controls float over it. Large, steady numbers whose digits do not jump around. One strong accent colour. Good contrast in sunlight and in a dark cabin.
- One-handed use: main buttons at the bottom, touch targets of at least 48 dp.
- Tabs: Map, Journeys, Saved maps, Settings. One big Start button. Starting must take at most two taps after the first time: choose a mode, press Start. Destination is optional.
- First launch: three short screens at most, then ask for each permission only when it is needed and explain why in one sentence. If I refuse, explain how to turn it on later. Do not get stuck.
- Handle notches, gesture bars, small phones, large text and rotation.
- Make a proper app icon and splash screen.
- Add a help page with: use a window seat, hold the phone near the window, start before take-off when crew rules allow, keep airplane mode on, follow the crew's instructions. Also add short instructions for stopping battery restrictions on Xiaomi, Oppo, Vivo, Realme, OnePlus and Samsung phones, with a button that opens the right settings page where possible.
- Settings > Problem report: one button copies a text report with app version, phone model, Android version, permissions, recent errors and recording events. Do not include exact locations. I will paste it to you when something breaks.

============================================================
L. BUILD, SIGNING AND DOWNLOAD
============================================================
I will install the app by opening the repository's release page on my phone and downloading the APK. There is no Play Store and no computer cable.

L1. Workflow .github/workflows/build.yml
- Runs on push to every branch except ci-logs, and by hand. Do not use pull_request_target. Permission: contents: write. Never print secrets.
- Runs must not cancel each other. A newer push may wait.
- Job 1, checks: install from the lock file, type check, lint, unit tests, browser tests, web build.
- Job 2, Android: correct Java version, Gradle cache, Kotlin unit tests, signed release APK. Check the signature with apksigner and print the certificate fingerprint. Fail if the fingerprint differs from the one stored in docs/SIGNING.md.
- Job 3, emulator tests from section N. Reported honestly, but does not block the release.
- Job 4, release, only for main: create a GitHub Release with the tag v1.0.<run number> and the same version inside the app. Attach the APK under the fixed name GPS-Buddy.apk so this link always gives the newest version:
  https://github.com/Phoenix-tear/GPS-Buddy/releases/latest/download/GPS-Buddy.apk
  Release notes in plain English: what is new, how to install, known problems. Also attach a SHA-256 checksum. Keep the 15 newest releases and delete older ones.
- Last job, always, also after failures: push the result to a branch called ci-logs as <commit sha>/status.json (sha, run number, success or failure, failed step, emulator result, release link) and <commit sha>/log.txt (last 400 lines of the failed step). Make sure no secret can appear in it.

L2. How you read build results with git only
After each push, wait for the result in a background command that checks about once a minute, for up to 45 minutes:
    git fetch origin ci-logs
    git show origin/ci-logs:<commit sha>/status.json
If it failed, read log.txt from the same place, fix the cause, push again. While a build is running, continue with other work. If ci-logs itself does not work, use the public GitHub REST API without login, at most 40 requests per hour.

L3. Signing key
Android accepts an update only if it is signed with the same key as the installed app. If the key changes, I must uninstall the app and I lose my journeys. The repository is public, so the key must NEVER be committed.
- During the preflight, create one strong key, valid for 30 years, as a PKCS12 file in the folder "signing", which is ignored by git. If Java is not on this PC, create it with a small Node script and a well-known library. Generate a long random password.
- Write the key as base64 to signing/key.base64.txt and the password to signing/password.txt. Never show their contents in the chat or in a log.
- I add them once on GitHub as Actions secrets named SIGNING_KEY_BASE64 and SIGNING_PASSWORD.
- Put the public certificate fingerprint and these instructions in docs/SIGNING.md.
- If the secrets are missing, the workflow still builds and tests, but publishes the APK only as a pre-release called "TEST BUILD, do not keep data in it", signed with a temporary key.
- Never create a second key when one exists.

L4. README
A good public README: what the app does, screenshots from demo mode, a big download link, how to install, privacy, map credits, how to build.

============================================================
M. MILESTONES
============================================================
Break each one into sub-tasks in docs/PROGRESS.md before you start it.
0. Preflight (while I am awake).
1. Project skeleton, core logic with tests, design tokens, and a green signed build that opens on a phone.
2. Map proof from section D, online and offline.
3. Recorder plugin, database, recovery, browser mock and demo journeys.
4. Offline maps and route download.
5. Live 3D screen, vehicles, cameras, numbers.
6. Camera and stamps.
7. Journeys, charts, replay, GPX, backup and restore.
8. First launch, help, settings, problem report, cabin mode, design polish in at least two rounds.
9. Tests from section N, separate review, fixes.
10. Definition of done from section Q, README, final release.
If everything is finished and usage is left, do not start new features. Test harder, improve speed, and polish the design.

============================================================
N. TESTING
============================================================
- Unit tests: distance, bearing, great circle, date line, strip-to-tiles calculation, download limits, terrain enlargement, unit conversion, bad-point filter, gap handling, statistics, GPX, backup and restore, and database upgrades.
- Browser tests with playwright-core and the installed browser, on a phone-sized screen: complete demo flight, network blocked, download flow, camera with a fake video, journeys, all themes. Take screenshots of every screen, LOOK at them, and fix what is ugly, cut off, overlapping or unreadable. Do at least two rounds.
- Android tests in GitHub Actions on an emulator: start a recording, send GPS positions, turn the screen off, swipe the app away, wait, then check that the points were still saved. Also kill the app process and check that the journey is recovered. If the emulator is unreliable, do not let it block the release, but tell me the truth about the result.
- Make a simulated 14-hour flight and check that memory, database size and map speed stay healthy.
- When everything is finished, use a separate subagent that has not seen your work to review the code against sections B to L. Fix what it finds.

============================================================
O. WHAT TO TELL ME IN THE MORNING
============================================================
Write it to docs/MORNING_REPORT.md and also show it in the chat, in under 250 words:
1. The download link and the version.
2. What is finished, and what is not.
3. The phone tests from docs/PHONE_TESTS.md in the best order: demo flight at home, a walk with the screen off, a short car ride as a passenger in airplane mode, then a real flight.
4. Anything I must do myself.

============================================================
P. ARCHITECTURE DETAILS
============================================================
Use this as the starting point. Improve it where you have a good reason, and write the reason down.

P1. Folders
- src/app (screens and navigation), src/map (MapLibre setup, tile protocol, cameras), src/three (vehicles, trail), src/core (pure logic without interface or phone code: geo, units, stats, filters, gaps, corridor), src/data (typed access to the plugin), src/recorder (plugin interface plus browser mock), src/sim (demo journeys), src/camera, src/ui (design tokens and components), android/ (Kotlin plugin, service, database), scripts/, tests/, docs/.
- src/core must be pure functions with full unit tests. This is where correctness lives.
- Strict TypeScript. No "any" in core and data.

P2. Database (SQLite, owned by Kotlin, versioned upgrades from day one)
- journey: id (UUID), name, mode, status (recording, paused, finished), is_demo, started_at_utc, ended_at_utc, start and end time zone, origin, destination, planned_route, seat_side, notes, summary values, created_at, updated_at.
- point: id, journey_id, t_utc_ms, monotonic_ms, lat, lon, alt_raw_m, alt_msl_m, speed_mps, heading_deg, h_acc_m, v_acc_m, sats_used, pressure_hpa, flags (bit field). Index on journey_id and t_utc_ms.
- event: id, journey_id, t_utc_ms, type (gap_start, gap_end, moment, takeoff, landing, service_restart), data.
- photo: id, journey_id, t_utc_ms, clean_uri, stamped_uri, lat, lon, alt_msl_m, speed_mps, fix_age_ms.
- offline_region: id, name, mode, geometry, detail, status, tiles_total, tiles_done, bytes. offline_tile: source, z, x, y, bytes, last_used, plus which regions need it, so that deleting one region keeps tiles another region uses.
- Store everything in SI units and UTC. Convert only when showing it.
- Use the monotonic clock for durations, because the phone clock can change during a flight.

P3. Recorder plugin interface (write the TypeScript types first, then implement both Kotlin and the browser mock against them)
- start(journey), stop(), pause(), resume(), getState(), markMoment(note)
- events: fix, gpsStatus, stateChanged, downloadProgress, error
- listJourneys(filter), getJourney(id), getPoints(id, fromTime, toTime, maxPoints), updateJourney, deleteJourney, restoreJourney
- estimateRegion, downloadRegion, pauseDownload, resumeDownload, deleteRegion, verifyRegion, getTile(source, z, x, y), storageInfo
- savePhoto, exportBackup, importBackup, shareFile, problemReport, openBatterySettings
- Large results are read in pages or passed as files, not as one giant message between Kotlin and the web view.
- When the app becomes visible again, first load the points missed in the background, then continue with live events, without duplicates.

P4. Map and 3D
- One MapLibre map stays alive for the whole app. Do not create a new one per screen, because phones allow only a few WebGL contexts.
- One Three.js renderer shares MapLibre's WebGL context. Restore the WebGL state after drawing. Handle a lost context by rebuilding the scene.
- Send only the visible, simplified part of the trail to the graphics card. Append new points without rebuilding everything.
- Interpolate between GPS fixes with a delay of about one fix, so the movement is smooth and still based on real data.
- Use headings along the shortest way (359 to 1 degree is 2 degrees). Ignore heading when nearly standing still.

P5. Tile maths
- Corridor: split the great circle into short pieces, take all tiles within the given distance per zoom, remove duplicates, handle the date line, limit latitude to the web map range.
- Estimate size from measured average tile sizes per source and zoom, and correct the estimate while downloading.
- Save a tile first under a temporary name, check it is a valid image or tile, then rename it, so a crash can never leave a broken tile.

============================================================
Q. DEFINITION OF DONE FOR THIS NIGHT
============================================================
Write docs/ACCEPTANCE-1.md with one line for each of these, and next to it the proof (test name, screenshot file or build link):
1. The newest build on main is green and the release link gives a signed GPS-Buddy.apk.
2. The app opens to a globe without internet on the first launch.
3. A demo flight Delhi to Leh plays from start to finish with 3D terrain, a 3D plane, a trail in the air and live numbers.
4. The same demo works with the network blocked after the route was downloaded.
5. GPS gaps are shown as estimated and are not in the statistics.
6. A recording survives the screen being off, the app being swiped away and the process being killed.
7. A stamped photo and a clean photo are saved, with correct EXIF data, in all three styles.
8. Journeys can be opened, replayed, exported as GPX, backed up and restored without differences.
9. Every screen was checked by looking at screenshots in light, dark and cabin mode.
10. The 14-hour simulated flight stays within healthy memory and speed limits.
11. No secret and no personal data is in the repository or its history.
12. Sections B to L and P were reviewed by a separate subagent and the findings are fixed or listed.
If something can only be proven on a real phone, write "NEEDS PHONE TEST" and add it to docs/PHONE_TESTS.md with exact steps. That is acceptable. Claiming it works is not.
