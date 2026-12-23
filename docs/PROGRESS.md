# Progress

## Now

Everything for the first version is finished.

## Next three steps

1. The owner does the phone tests in PHONE_TESTS.md.
2. Fix what the phone tests show.
3. New wishes of the owner.

## Known problems

None known. Things that need a real phone are in PHONE_TESTS.md.

## Milestones

- [x] 0. Preflight
  - [x] Folder, versions, git, remote
  - [x] Spec saved and headings compared
  - [x] Project files
  - [x] Minimal app and workflow written
  - [x] Signing key created
  - [x] Pushed to GitHub
  - [x] Secrets saved by the owner
  - [x] Green build with the real key (build 4, v1.0.4), ci-logs readable, release link checked
  - [x] Browser test and screenshot checked
- [x] 1. Project skeleton, core logic with tests, design tokens, green signed build
  - [x] Geometry, units, filter, gaps, statistics, tiles, limits, terrain, time, GPX (src/core, 64 tests)
  - [x] Design tokens for dark, light and cabin
  - [x] App icon, splash screen, dark system bars
  - [x] Green build confirmed (build 6), emulator screenshot looked at
- [x] 2. Map proof (section D), online and offline
  - [x] Sources and licences verified (see DECISIONS.md)
  - [x] Proof page with globe, terrain, satellite, plane at 11,000 m, trail and curtain
  - [x] Same views with the network blocked: no errors, no missing tiles
- [x] 3. Recorder plugin, database, recovery, browser mock, demo journeys
  - [x] TypeScript interface for the plugin
  - [x] Browser mock with the same interface
  - [x] Demo journeys
  - [x] Kotlin: filter, statistics, geoid with shared test vectors (build 11)
  - [x] Kotlin: database with versioned upgrades (build 11)
  - [x] Kotlin: foreground service, notification, wake lock, recovery (build 11: unit tests, emulator "app open" and "screen off")
  - [x] Kotlin: plugin and demo feed
  - [x] Emulator tests: app removed, process kill (build 19)
- [x] 4. Offline maps and route download
  - [x] Tile store, gentle downloader, world map in Kotlin (tests: MapsTest)
  - [x] Tile protocol with cut-outs, map style, offline places
  - [x] Route planner with search, tap on the map, stops, size estimate
  - [x] Saved maps: progress, pause, continue, delete, storage
  - [x] Offline preview, tested with the network blocked (browser test "download")
- [x] 5. Live 3D screen, vehicles, cameras, numbers
  - [x] Vehicles, trail, chase/top/pilot/free cameras
  - [x] Live numbers, GPS search help, gap label, glance view, battery saver (browser tests "flight", "glance", "record")
- [x] 6. Camera and stamps
  - [x] Camera screen, three stamp styles, preview (browser test "camera")
  - [x] Kotlin: gallery, EXIF, phone camera (FilesTest, emulator build 19)
  - [x] Stamps looked at on bright and dark photos, portrait and landscape
- [x] 7. Journeys, charts, replay, GPX, backup and restore
  - [x] List, details, charts, replay, edit, delete with undo, GPX, share card (browser test "journeys")
  - [x] Kotlin: backup and restore (FilesTest, emulator build 19)
- [x] 8. First launch, help, settings, problem report, cabin mode, design polish (two rounds)
  - [x] Welcome, help, about, settings, problem report
  - [x] Design round 1 (wide fonts, small and sideways screens, colours of the credits)
  - [x] Design round 2 (every screen in light, dark and cabin: camera dimmed, 48 px buttons, mode buttons in two rows on narrow phones, new maps appear at once)
- [x] 9. Tests (section N), separate review, fixes
  - [x] Browser test suite with 17 parts and the 14-hour flight
  - [x] 14-hour flight (browser: long-flight.mjs, Kotlin: aFlightOf14HoursStaysHealthy)
  - [x] Separate review and fixes (REVIEW-1.md)
  - [x] Emulator tests of the whole app (build 19: all passed)
- [x] 10. Definition of done (section Q), README, final release
  - [x] ACCEPTANCE-1.md, PHONE_TESTS.md, README with pictures, MORNING_REPORT.md
  - [x] History searched for secrets and personal data
  - [x] Final release: the build of the newest commit, see status.json in ci-logs
