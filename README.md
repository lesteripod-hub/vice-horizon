# Vice Horizon

Vice Horizon is a browser game with native desktop and Android packaging.

## Download the native ports

GitHub builds the Windows installer, portable Windows app, and Android APK
whenever game or packaging files change. Open the repository's **Actions** tab,
select the newest **Build native ports** run, and download the Windows or Android
artifact.

The Android APK is a debug-signed package for direct installation; it is not
configured for Google Play. Windows builds are unsigned, so Windows SmartScreen
may show a warning when launching them.

## Build locally

Requires Node.js 22. For Android, also install Java 21 and the Android SDK.

```sh
npm install
npm run build:windows
npm run build:android
```

For Android, finish the generated project build with:

```sh
cd android
./gradlew app:assembleDebug
```
