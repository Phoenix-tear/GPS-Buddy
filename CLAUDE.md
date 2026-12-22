# GPS Buddy

3D travel GPS app for Android: Capacitor, React, TypeScript, MapLibre, Three.js, and a Kotlin plugin called Recorder.

**Source of truth: `docs/SPEC-*.md`.** After every compaction or interruption, and at the start of every milestone, read this file,
`docs/PROGRESS.md` and the matching spec section, run `git status` and `git log --oneline -15`, then continue. Never restart finished work.

## Rules

- Never ask questions during the unattended run. Decide, note it in `docs/DECISIONS.md`, continue. Blocked items go in `docs/BLOCKED.md`.
- The repository is public. Never commit keys, passwords, personal data or real locations. Look at the staged files before each commit.
- Never open, print or commit the contents of `signing/`. Never create a second key.
- No force push, `git reset --hard`, `git clean`, installers or global settings changes.
- Never claim something works without running it. Never weaken a test.
- Keep `docs/PROGRESS.md` current. Commit and push every 30 to 60 minutes, directly to `main`, with plain git.
- Slow commands: run independent checks at the same time in one call. Measuring scripts should finish in about a minute.

## Commands

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`: independent, run them in parallel
- `npm run test:browser`: needs `npm run build` first. Single parts: `node tests/browser/run.mjs flight camera`. Screenshots go to `tests/output/`. Open and look at them.
- `npx cap sync android`: copy the web build into the Android project
- Android builds only on GitHub Actions: there is no Java or Android SDK on this PC.

Read a build result about once a minute, in the background, for up to 45 minutes:

    git fetch origin ci-logs
    git show origin/ci-logs:<commit sha>/status.json    # log.txt next to it has the failed step

Emulator screenshots are next to it as `emulator-*.png`: `git show origin/ci-logs:<sha>/emulator-start.png > tests/output/emulator-start.png`.
`bash scripts/wait-build.sh` does the waiting. `node scripts/verify-release.mjs` checks the published APK's checksum and certificate.

## Structure

- `app.config.json`: app name and ID, the only place to change them
- `src/app` screens, `src/core` pure tested logic, `src/ui` styles, `tests/browser` browser tests
- `android/app/src/main/kotlin`: Kotlin code. `android/app/src/test/kotlin`: its unit tests.
- `scripts/ci`: scripts used by `.github/workflows/build.yml`
- `src/three`: 3D frame maths, trail, vehicles, the MapLibre layer. `src/map`: map setup.
- `tests/proof`: map proof page. Build with `npx vite build --config tests/proof/vite.config.ts`, run with `node tests/browser/proof.mjs`.
- `node tests/browser/sheet.mjs out.png 380 a.png b.png` joins screenshots, so several can be looked at in one image.
- `src/app/live.ts`: the running journey. `src/app/store.ts`: settings and navigation. `src/camera`: camera and stamps.
- `node tests/browser/look.mjs mumbai-goa light 20000 chase`: picture of one demo moment.
- `node tests/browser/stamps.mjs`: all photo stamps on bright and dark pictures in one image. `node tests/browser/long-flight.mjs`: the 14-hour flight.
- `scripts/ci/emulator-recorder.sh` and `emulator-app.sh`: what the emulator proves. Results are in ci-logs as `emulator-recorder.txt` and `emulator-app.txt`.

## Pitfalls

- Kotlin unit tests run as `:app:testDebugUnitTest`: the Android Gradle Plugin 9 has no unit test task for release builds.
- TypeScript stays on 6.0 until typescript-eslint supports 7.
- Release builds are shrunk (`minifyEnabled`), so test the release APK, not only debug.
- `docs/SIGNING.md` must contain exactly one 64-character hex string: the build reads the fingerprint from it.
- `docs/RELEASE_NOTES.md` is published with every release. Update it with each milestone.
