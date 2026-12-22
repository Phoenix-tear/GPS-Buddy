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
