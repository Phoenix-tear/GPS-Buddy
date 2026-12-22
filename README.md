# GPS Buddy

A 3D travel GPS app for Android that shows your journey on a live 3D map, using only the phone's GPS. It is made for airplane mode.

**Early development.** The current version only opens a welcome screen.

[Download the newest APK](https://github.com/Phoenix-tear/GPS-Buddy/releases/latest/download/GPS-Buddy.apk)

GPS Buddy is for passengers and fun. It is not for navigation.

## Build

Needs Node 24. `npm ci`, then `npm run build` and `npx cap sync android`. The APK is built by GitHub Actions, see `.github/workflows/build.yml`.
