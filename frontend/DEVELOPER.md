# Developer Guide

This guide helps you get the Duolicious frontend running locally fast, run tests, and ship high‑quality pull requests.

---

## Quickstart

```bash
# 1) Install dependencies (also applies the repo's patches)
npm install

# 2) Run the app (pick one)
npm run web        # Web (recommended for first-time contributors)
npm run android    # Android (emulator or device required)
npm run ios        # iOS (macOS + Xcode required)
```

Optional: if you hit OpenSSL errors on some Node setups or file watch limits on Linux, see Troubleshooting below.

---

## Prerequisites

- Node.js and npm (LTS recommended)
- Git
- For native:
  - Android: Android Studio + SDK, an emulator or device
  - iOS: macOS with Xcode installed
- For end‑to‑end tests: Playwright browsers
  - Install once: `npx playwright install --with-deps`
- For end‑to‑end tests: `make`, to start the backend

You do not need to install the Expo CLI globally; commands are run via npm scripts or `npx`.

---

## Scripts you’ll use

- `npm run web` – start the app in the browser
- `npm run android` – run on Android
- `npm run ios` – run on iOS
- `npm test` – run unit tests (Jest)
- `npm run typecheck` – TypeScript type checks
- `npm run lint` – ESLint

---

## Environment configuration

Runtime configuration is provided to the app through Expo `extra` values (see `app.config.ts`) and read in `env/env.tsx`. Sensible localhost defaults exist for development, so you can usually skip this section. If you want to point the app at different backends, set these environment variables before running the app:

- `DUO_STATUS_URL` – status service base URL
- `DUO_API_URL` – API base URL
- `DUO_CHAT_URL` – websocket chat URL
- `DUO_IMAGES_URL` – images CDN/base URL
- `DUO_AUDIO_URL` – audio CDN/base URL
- `DUO_PARTNER_URL` – partner portal URL
- `DUO_LIVENESS_PAGE_URL` – web page the native apps load for the verification face check and age check
- `DUO_KID_PUBLISHABLE_KEY` – k-ID Kai publishable key (`kgp_test_…` or `kgp_live_…`) for the verification age check
- `DUO_KID_FRONTEND_API_URL` – k-ID Kai frontend API URL matching the publishable key (defaults to Kai's test API)
- `DUO_INVITE_URL` – invite landing page URL
- `DUO_WEB_VERSION` – web build/version identifier
- `DUO_KLIPY_API_KEY` – Klipy API key for GIFs
- `NOTIFICATION_ICON_URL` – desktop notification icon URL
- `NOTIFICATION_SOUND_URL` – desktop notification sound URL

### Use the production backend (optional)
```bash
export DUO_STATUS_URL=https://status.duolicious.app
export DUO_API_URL=https://api.duolicious.app
export DUO_CHAT_URL=wss://api.duolicious.app/chat
export DUO_IMAGES_URL=https://user-images.duolicious.app
export DUO_AUDIO_URL=https://user-audio.duolicious.app
export DUO_PARTNER_URL=${DUO_PARTNER_URL:-https://partner.duolicious.app}
export DUO_LIVENESS_PAGE_URL=https://duolicious.app/liveness
```

### Use a local/docker backend (optional)
```bash
export DUO_STATUS_URL=http://localhost:8080
export DUO_API_URL=http://localhost:5000
export DUO_CHAT_URL=ws://localhost:5000/chat
export DUO_IMAGES_URL=http://localhost:9090/s3-mock-bucket
export DUO_AUDIO_URL=http://localhost:9090/s3-mock-audio-bucket
export DUO_PARTNER_URL=${DUO_PARTNER_URL:-https://partner.duolicious.app}
```

---

## Testing and quality

### Unit tests (Jest)
```bash
npm test
```

### Type checks (TypeScript)
```bash
npm run typecheck
```

### Linting (ESLint)
```bash
npm run lint
# Optional auto-fix
npx eslint . --fix
```

### End‑to‑end tests (Playwright)
First‑time setup:
```bash
npx playwright install --with-deps
```
The tests drive the app against the real backend. From the repository root, this starts a fresh copy of the backend's test stack, with its rate limits switched off, waits for its API to be healthy, then runs the tests:
```bash
make e2e-backend frontend-e2e
```
`PROJECTS` picks the Playwright projects, e.g. `make e2e-backend frontend-e2e PROJECTS='desktop phone'`. To run Playwright yourself, as in the commands below, start the stack with `make e2e-backend` and wait until http://localhost:5000/health responds.

The `seed` project fills the database with a fixed cast of members (it needs `psql` on your `PATH`), and `screens.spec.ts` and `onboarding.spec.ts` compare each screen against the PNGs in `playwright-tests/*-snapshots/`, on desktop and phone layouts. Screenshots render differently between machines, so the committed PNGs come from CI: when a screen changes on purpose, download the failed job's `playwright-report-…` artifact and copy each `test-results/**/<name>-actual.png` over the matching snapshot. New screens write their first PNG into `playwright-tests/*-snapshots/` in the same artifact.

`gestures.spec.ts` checks what taps, long presses, swipes and clicks do in a conversation. It makes its own members, so it doesn't need the `seed` project: `make e2e-backend frontend-e2e PROJECTS='gestures-desktop gestures-phone'`. It only runs in Chrome. `make android-gestures`, described below, covers the Android app, but changes to gestures still need trying in Safari on an iPhone and in the iPhone app.

From `frontend/`, run tests and capture traces:
```bash
npx playwright test --trace on
```
Open a saved trace (example):
```bash
npx playwright show-trace -b firefox playwright-report/data/*.zip
```
Record a new test:
```bash
npx playwright codegen http://localhost:8081
```

### End‑to‑end tests (Android app)
The flows in `maestro/` drive a release build of the Android app with [Maestro](https://docs.maestro.dev). You need Maestro and `adb` on your `PATH`, and one running x86_64 Android emulator. From the repository root, this starts the backend's test stack, builds an APK that talks to it, seeds it with Playwright's `seed` project, installs the APK on the emulator, then runs the flows:
```bash
make e2e-backend android-apk android-e2e
```
`make android-gestures` then runs `maestro/gestures/`, which checks what taps, long presses and swipes do in a conversation, on the emulator `android-e2e` set up.

The APK reaches the test stack through `adb reverse`, so it only works on an emulator or device connected to the machine running the stack.

The flows also screenshot the screens `screens.spec.ts` and `onboarding.spec.ts` cover, in light and dark, except the face check, the paywall and the desktop-only shots. `maestro/compare-screenshots.ts` then compares each one with its PNG in `maestro/screenshots/`, using Playwright's image comparison with the web suite's tolerance, since the emulator draws some screens slightly differently on each launch. First it paints over the parts of Android's system bars that change from run to run: the clock and every status icon except the battery, and the navigation handle. To keep the rest steady, `make android-apk` sets `DUO_SCREENSHOT_MODE=1`, which makes the app load `screenshot-mode/screenshot-mode.ts` at startup. Like the web suite's `stable-page.ts`, it makes `Math.random` repeatable, reports 1,234 active members, shows every clock time as 12:00 pm and hides text carets. `make android-e2e` sets the emulator's clock to 2 hours after the seed, in a time zone that puts the seed around noon, as the web suite does with Playwright's clock. It also turns off animations, the spell checker and the dialogs Android shows when an app stops responding. The committed PNGs come from CI's emulator (API 34, `google_apis`, x86_64, Pixel 7): when a screen changes on purpose, download the failed job's `maestro-output` artifact and copy each `maestro-output/test-results/**/<name>-actual.png` over the matching PNG in `maestro/screenshots/`. New screens write their first PNG into `maestro/screenshots/` in the same artifact. Locally, Playwright's report of the comparison lands in `maestro-output/report/`. If your emulator's status bar is shorter than CI's 136 px, every screenshot differs; `adb shell cmd overlay enable com.android.internal.display.cutout.emulation.hole` gives it CI's height.

GitHub Actions will run Jest, Playwright, type checks, and ESLint on pull requests. The Maestro flows take much longer, so they only run on release pull requests, titled like `Version 1.2.3`, or when started with "Run workflow" on the Frontend Android Tests workflow in the Actions tab. Aim for green checks locally before opening a PR.

---

## Troubleshooting

- OpenSSL error on some Node versions:
  ```bash
  export NODE_OPTIONS=--openssl-legacy-provider
  ```
- Linux file watcher limits (large projects):
  ```bash
  echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p
  ```
- Expo cache hiccups (rare):
  ```bash
  npx expo start -c
  ```

---

## Building the Android APK

Add this to `.credentials.json`:

```json
{
  "android": {
    "keystore": {
      "keystorePath": "/path/to/duolicious.keystore",
      "keystorePassword": "REPLACE-WITH-KEYSTORE-PASSWORD",
      "keyAlias": "duolicious",
      "keyPassword": "REPLACE-WITH-KEY-PASSWORD"
    }
  }
}
```

Then to build a production release:

```bash
./build-apk.sh
```

Or to build an APK for local development:

```bash
./build-apk.sh --profile preview
```

If you want to install the APK:

```bash
adb install android/app/build/outputs/apk/release/app-release.apk
```

---

## Building the iOS App

```bash
./build-ipa.sh
```

To generate an ad-hoc ipa file:

```bash
./build-ipa.sh --profile preview
```

---

## Sending Duolicious to Tim Apple

```bash
xcrun altool --upload-app -t ios -u "email@exmaple.com" -p "password" -f /path/to/duolicious-frontend/build-1720942386773.ipa
```
