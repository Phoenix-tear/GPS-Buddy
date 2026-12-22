# Progress

## Now

Milestone 3: recorder plugin.

## Next three steps

1. Green build with the Kotlin recorder, emulator recorder test looked at.
2. Tile server and downloader in Kotlin (section F).
3. World tiles script, map style, tile protocol with cut-outs.

## Known problems

None.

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
- [ ] 3. Recorder plugin, database, recovery, browser mock, demo journeys
  - [x] TypeScript interface for the plugin
  - [x] Browser mock with the same interface
  - [x] Demo journeys
  - [ ] Kotlin: filter, statistics, geoid with shared test vectors
  - [ ] Kotlin: database with versioned upgrades
  - [ ] Kotlin: foreground service, notification, wake lock, recovery
  - [ ] Kotlin: plugin and demo feed
  - [ ] Emulator tests: screen off, swipe away, process kill
- [ ] 4. Offline maps and route download
- [ ] 5. Live 3D screen, vehicles, cameras, numbers
- [ ] 6. Camera and stamps
- [ ] 7. Journeys, charts, replay, GPX, backup and restore
- [ ] 8. First launch, help, settings, problem report, cabin mode, design polish (two rounds)
- [ ] 9. Tests (section N), separate review, fixes
- [ ] 10. Definition of done (section Q), README, final release
