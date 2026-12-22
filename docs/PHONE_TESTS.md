# Tests on a real phone

An emulator has no real GPS chip, no battery limits of phone makers and no slow graphics chip. Do these tests in this order. If something fails: Settings > Problem report > Copy the report, and paste it to Claude.

## 1. At home, 10 minutes

1. Install the APK and open it in airplane mode. Expected: three short screens, then a globe with pictures.
2. Tap **Try it with a demo journey**, choose **Delhi to Leh**, then **10x**. Expected: smooth movement, mountains, a trail in the air, changing numbers. Internet on for this step.
3. Tap **Photo** and take one photo in each of the three styles. Expected: the live picture shows the stamp, and the gallery has an album "GPS Buddy" with a stamped and a clean photo each. The stamp says DEMO.
4. Tap **Stop**. Open the journey, press play, pull the slider, share the picture.
5. Settings > **Back up everything**. Expected: a ZIP file in Downloads/GPS Buddy.
6. Settings > **Stop battery restrictions**. Expected: the right page of your phone opens. Allow GPS Buddy to run without limits.

## 2. A walk with the screen off, 20 minutes

1. Outside, choose **Walk**, tap **Start** and allow the exact location "while using the app".
2. Wait for the first position, switch the screen off and walk for 10 minutes.
3. Switch it on. Expected: the whole way is there, also the part with the screen off.
4. Swipe the app away from the recent apps and walk for 5 minutes. Expected: the notification stays, and after opening the app nothing is missing.
5. Stop. Compare distance and altitude with what you know.
6. Take one photo during the walk. Expected: in the gallery, the photo details show the right place.

## 3. A car ride as a passenger, in airplane mode

1. At home on Wi-Fi: Saved maps > **Map for a route**, choose **Car**, start, destination and one stop on the real road. Download it. Expected: "Ready for airplane mode".
2. Tap **Preview without internet** and look at the route.
3. In the car: airplane mode on, choose **Car**, tap **Start**. Expected: above 10 km/h only a large speed is shown. Tap **I'm a passenger**.
4. Look at the map for 10 minutes. Expected: smooth movement, no holes, and the phone does not get hot. Try **Battery saver** if it does.
5. Drive through a tunnel or cover the phone. Expected: "Estimated - no GPS for ...", and no gap is counted as distance on the road.

## 4. A real flight

1. The day before: download the map for the flight with mode **Plane**. Make a backup.
2. Window seat. Airplane mode on. Tap **Start** before take-off if the crew allows it, phone close to the window.
3. Expected: the first position within some minutes, then altitude close to the captain's announcement (cabin displays can differ by 100 to 300 m, because planes measure air pressure).
4. Switch the screen off for a while. Try the dark **Cabin** look.
5. After landing: Stop, look at the journey, make a backup.
