# GPS Buddy

See where you are in the plane, on a live 3D map, without internet. GPS Buddy uses only the phone's own GPS, so it works in airplane mode. It is also made for car, train, ship, bike and walking.

## [Download the newest APK](https://github.com/Phoenix-tear/GPS-Buddy/releases/latest/download/GPS-Buddy.apk)

For Android 8 or newer.

![Demo flight from Delhi to Leh, the saved journey, and a picture to share](docs/screenshots/journey.jpg)

## What it does

- **Live 3D map**: globe, real mountains, satellite pictures and a 3D vehicle with its trail in the air
- **Works offline**: download the map of your route at home, then switch on airplane mode
- **Records in the background**, also with the screen off. After a crash or an empty battery the same journey continues
- **Honest numbers**: when GPS is lost, the position is marked as estimated and never saved
- **Photos with a stamp**: altitude, speed and place in three styles, plus a clean copy
- **Your journeys**: 3D route, charts, replay, GPX export, a picture to share, backup and restore
- **Demo journeys**: try everything at home, for example a flight over the Himalayas

![Map download for a route, cabin mode for night flights, and the light theme](docs/screenshots/more.jpg)

## Install

1. Open the download link above on your Android phone.
2. If Android asks, allow your browser to install apps.
3. Open the file and tap **Install**.

Updates install over the old version and keep your journeys. Removing the app deletes them, so make a backup first: Settings > Back up everything.

## Tips for a flight

Take a window seat, hold the phone close to the window and start before take-off if the crew allows it. The first position can take several minutes. Always follow the crew's instructions.

GPS Buddy is for passengers and for fun. **Do not use it to navigate.**

## Privacy

There is no account, no server, no advertising and no tracking. Journeys and photos stay on your phone. Only the map comes from the internet: the map servers below see which area you load, like any website. You can switch this off in Settings.

## Map credits

- Satellite pictures: [Sentinel-2 cloudless](https://s2maps.eu) 2016 by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2016, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Roads, water, borders and names: [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org), data from [OpenStreetMap](https://www.openstreetmap.org/copyright)
- Terrain: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen on AWS
- Places and airports: [Natural Earth](https://www.naturalearthdata.com) and [OurAirports](https://ourairports.com)

The complete list is in the app: Settings > About.

## Build

Needs Node 24.

    npm ci
    npm run build
    npm test
    npm run test:browser
    npx cap sync android

The browser tests use the Edge or Chrome that is installed on the computer. The APK is built and signed by GitHub Actions, see `.github/workflows/build.yml` and `docs/SIGNING.md`.
