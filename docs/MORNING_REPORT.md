# Good morning!

**Download:** https://github.com/Phoenix-tear/GPS-Buddy/releases/latest/download/GPS-Buddy.apk (version 1.0.20, signed with your key)

## Finished

Everything in the specification is built: live 3D map, background recording, map download for airplane mode, camera with three stamps, journeys with charts, replay, GPX and backup, five demos, and light, dark and cabin looks.

Tested with 107 unit tests, 17 browser test parts, a simulated 14-hour flight and an Android emulator. There the recording survived the screen being off, removing the app and killing its process. A separate reviewer found 25 problems. All are handled.

## Not proven yet

No real phone or plane was available. Real GPS, battery use, smoothness and the limits of phone makers are open. On the emulator the swipe itself did not work, so the app was removed with Android's own command.

## Your tests, in this order (docs/PHONE_TESTS.md)

1. Demo flight at home
2. A walk with the screen off
3. A short car ride as a passenger, in airplane mode
4. A real flight

## Only you can do this

- **Copy the folder `signing` to a safe place, for example a USB stick.** Without this key, updates cannot be installed and you would lose your journeys. Never upload it publicly.
- Install the APK. If something fails: Settings > Problem report, and paste it to me.
