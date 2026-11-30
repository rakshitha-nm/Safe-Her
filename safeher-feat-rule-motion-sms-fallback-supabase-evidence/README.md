# SafeHer

**Autonomous Women Protection System Using Multimodal Threat Detection**

An academic prototype. SafeHer detects predefined abnormal motion patterns and
distress voice keywords, combines those signals into a threat score, and — after
a verification period the user can cancel — initiates an emergency workflow that
shares the minimum necessary information with trusted contacts.

> SafeHer cannot guarantee that an emergency will be identified. False positives
> and false negatives are both expected. It should never be relied on as anyone's
> only means of personal safety.

---

## Build status

This repository is built in phases. **All 10 phases are complete.**

| Phase | Scope | Status |
| ----- | ----- | ------ |
| 1 | Project foundation, design system, Firebase, authentication | **Done** |
| 2 | Profile, emergency contacts, settings | **Done** |
| 3 | Manual SOS, location, emergency events, contact alerts | **Done** |
| 4 | Accelerometer + gyroscope, buffering, background spike | **Done** |
| 5 | Motion ML: dataset, training, evaluation, on-device inference | **Done** (no model trained — see docs/ml.md) |
| 6 | Distress keyword detection (English, Hindi, Kannada) | **Done** |
| 7 | Threat fusion, verification countdown, automatic emergency | **Done** |
| 8 | Evidence capture, Storage rules, privacy controls | **Done** |
| 9 | Unit, integration and device testing; false-positive analysis | **Done** (device protocol pending hardware) |
| 10 | Polish, documentation, EAS build | **Done** |

Screens for later phases exist as routes but state plainly that they are not
built yet. Nothing in this build simulates functionality it does not have.

### What works today

**Accounts (Phase 1)**
- Registration with validated name, email, phone (E.164) and password
- Sign in, sign out, and password reset by email
- A session that survives restarting the app, via AsyncStorage persistence
- A clear setup screen when `.env` is missing, instead of a blank screen

**User data (Phase 2)**
- Trusted contacts: add, edit, remove, and mark which ones are alerted
- Profile editing (email is fixed, since it is the sign-in identifier)
- Safety settings: detection toggles, verification countdown, voice languages,
  privacy controls — persisted per user and merged field-by-field over defaults
  so older documents stay readable
- Manual SOS has no off switch anywhere, by construction
- Firestore rules validate the shape of every contact and settings write

**Emergency (Phase 3)**
- One-press SOS — no confirmation dialog, because nothing leaves the device
  until you tap again on the next screen
- Every event is written to SQLite *before* any network call, so it survives a
  dead network, a killed process, or a failed Firebase write
- Location capture with a 10 s cap, falling back to the last known position and
  recording *why* location is missing when it is
- An SMS composer prefilled with your name, the time and a maps link
- Emergency history, with unsynced events flagged and retried automatically
- An emergency left open when the app was killed is recovered on next launch
- 22 unit tests covering the state machine and alert wording

**Sensors (Phase 4)**
- Fused accelerometer + gyroscope sampling at 50 Hz, foreground only
- Fixed-capacity ring buffer — no unbounded growth during a long session
- A sensor debug screen reporting live axes and delivery statistics, which is
  also the instrument for measuring what Android does when the app is
  backgrounded (see docs/technical-limitations.md)

**Motion ML (Phase 5)**
- Complete training pipeline: in-app CSV recorder → subject-wise splitting →
  TensorFlow MLP → JSON weight export → TypeScript forward pass
- Cross-language parity test: TypeScript matches NumPy to **1e-9** on both
  features and output probabilities
- Model files are validated at load — wrong feature count, mismatched layer
  shapes or a non-softmax output layer are all rejected
- **No trained model ships.** Training needs recordings from several people on
  real hardware; the app reports motion detection as unavailable rather than
  emitting scores from weights fitted to synthetic data

**Voice (Phase 6)**
- Distress keyword detection in English, Hindi and Kannada, with the keyword
  list as configuration rather than constants spread through the app
- Whole-word and contiguous-phrase matching, so "helpless" and "stopwatch" do
  not raise an alarm — with single-character tolerance enabled only for keywords
  long enough that one edit cannot reach a common word
- A device capability probe: recogniser presence, on-device support, Android API
  level, and which of your languages the device actually reports
- Transcripts are matched in memory and discarded — never uploaded, never stored,
  never put in an alert

**Threat fusion (Phase 7)**
- A pure fusion function — no clock reads, no store access, no I/O — so every
  case is reachable from a test table
- **No single modality can trigger an emergency**, however confident it is;
  escalation requires two independent signals
- A verification countdown that recomputes from the trigger timestamp, so
  suspending the app cannot freeze it or swallow an alert
- The countdown states *why* it fired, in plain words

**Evidence and privacy (Phase 8)**
- Audio capture only after an emergency is confirmed, off by default, one
  20-second clip — the recorder is mounted on a screen unreachable before then
- Events store the storage *path*, never a public URL, so access stays revocable
- Storage rules cap size and content type, and forbid overwriting a clip
- A privacy screen stating what is and is not collected, with deletion controls
- Events become deletable 24 hours after closing — long enough that someone with
  a stolen phone cannot erase what just happened

**Training loop (Phases A–F)**
- Training mode: labelled sessions for 7 actions, stored locally, uploaded to
  Firestore with **Send to PC** (Storage needs Blaze, so it goes to Firestore)
- `download_dataset.py` pulls sessions straight into the training pipeline
- Trains **both** a 1D CNN and an MLP on the same leakage-free split and reports
  which won — splitting by subject where possible, by session otherwise, never
  by row
- `ModelManager` + prediction smoothing: a run of confident predictions is
  required before anything reaches the threat engine
- Emergency events record `predictedAction`, `predictedConfidence` and
  `modelVersion`, and the trigger type names the modality that fired
- Emergency state persists across app kill; a notification tap opens the
  emergency screen rather than home
- Safe Mode setup explains each permission where it is requested — and states
  plainly what background monitoring cannot do

**Testing (Phase 9)**
- 120 unit tests and 25 security-rules tests run against a real Firestore
  emulator — not mocks
- A shipped false-alarm instrument: run a monitoring session through ordinary
  activity and read the escalation rate straight off the Detection log screen
- A written device protocol with empty result tables, because no Android
  hardware was available — see docs/testing.md

**Polish (Phase 10)**
- `npx expo-doctor` reports 21/21 checks passing
- EAS build profiles for development, preview (APK) and production (AAB)
- Every interactive control meets Android's 48 dp minimum touch target
- Evidence playback, so you can hear what was actually recorded on your behalf

---

## Technology

| Layer | Choice |
| ----- | ------ |
| App | Expo SDK 57, React Native 0.86, TypeScript (strict) |
| Routing | Expo Router (file-based, typed routes) |
| State | Zustand |
| Backend | Firebase Auth, Cloud Firestore, Cloud Storage, Cloud Functions |
| Sensors | expo-sensors, expo-location, expo-audio *(phases 4–6)* |
| On-device ML | TypeScript inference over weights exported from TensorFlow *(phase 5)* |
| ML training | Python 3.12, TensorFlow, scikit-learn, NumPy, Pandas *(phase 5)* |
| Build | EAS Build |

Two substitutions from the original specification, both forced by verified Expo
constraints, are explained in [docs/technical-limitations.md](docs/technical-limitations.md):
the on-device ML runtime, and how trusted contacts are actually reached.

---

## Setup

### Prerequisites

- Node.js 20 or newer (developed on 24.18.0)
- npm 10 or newer
- An Android device or emulator
- A Firebase project

### 1. Install

```bash
git clone <your-repo-url>
cd safeher
npm install
```

### 2. Create a Firebase project

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. **Build → Authentication → Sign-in method →** enable **Email/Password**.
3. **Build → Firestore Database →** create a database. Choose **production mode**;
   the rules in this repository replace the defaults.
4. **Project settings → Your apps →** register **two** apps:

| App type | Gives you | Needed for |
| -------- | --------- | ---------- |
| **Web** (`</>` icon) | `apiKey`, `appId` for `.env` | Auth, Firestore, Storage — **the app will not start without this** |
| **Android** | `google-services.json` | Cloud Messaging in a dev/production build |

This trips people up: `google-services.json` is the *native* Android config and
the Firebase **JS SDK does not read it**. This app uses the JS SDK, so a Web app
registration is required even though the target is Android.

The Android app's package name must match `android.package` in `app.config.ts`
(`com.shubhamsomwanshi11.safeher`). A mismatch makes FCM fail at runtime with no
useful error.

### 3. Configure the environment

```bash
cp .env.example .env
```

Fill in the six `EXPO_PUBLIC_FIREBASE_*` values from the **Web** app config.

Four of them can be derived from `google-services.json` if you already have it —
`projectId`, `storageBucket`, `messagingSenderId` (its `project_number`), and
`authDomain` (`<projectId>.firebaseapp.com`). Only `apiKey` and `appId` must come
from the Web app registration.

These values are not secrets — a Firebase web config is shipped to every client
by design, and access is controlled by Security Rules. They live in `.env` so the
repository stays portable between Firebase projects. `.env` is gitignored.

If any value is missing, the app shows a setup screen naming the missing keys
rather than failing with an opaque Firebase error.

### 4. Deploy the security rules

```bash
npm install -g firebase-tools
firebase login
firebase use --add          # select your project
firebase deploy --only firestore:rules,storage:rules
```

**Do not skip this.** A database left in test mode is readable by anyone.

### 5. Run

```bash
npx expo start
```

Press `a` for Android, or scan the QR code with Expo Go.

### Expo Go vs development build

The app **runs in Expo Go** with two detectors degraded, because both ship native
code Expo Go cannot load:

| In Expo Go | Works |
| ---------- | ----- |
| Auth, contacts, settings, profile | yes |
| Manual SOS, location, SQLite, history, SMS composer | yes |
| Local notifications | no — reported as unavailable |
| Voice detection | no — reported as needing a development build |

Both modules are loaded lazily and report their absence rather than throwing. An
earlier version imported them at module scope, which crashed the entire app on
launch in Expo Go — a whole-app failure caused by one optional detector.

For the full feature set, build a development client (see **Building with EAS**).

---

## Building with EAS

Phases 1–5 run in **Expo Go**. From Phase 6 a development build is required,
because speech recognition ships native code behind a config plugin.

```bash
npm install -g eas-cli
eas login
eas init
```

Set the Firebase config as EAS environment variables — `.env` is not uploaded:

```bash
eas env:create --name EXPO_PUBLIC_FIREBASE_API_KEY --value <value> --visibility plaintext
# repeat for the other five EXPO_PUBLIC_FIREBASE_* keys
```

Then build:

| Profile | Output | Use |
| ------- | ------ | --- |
| `eas build -p android --profile development` | APK with dev client | Day-to-day development from Phase 6 |
| `eas build -p android --profile preview` | Installable APK | Demos and device testing |
| `eas build -p android --profile production` | AAB | Play Store submission |

The config plugin chain has been verified with `npx expo config --type
introspect`: it produces `RECORD_AUDIO`, `ACCESS_FINE_LOCATION`,
`POST_NOTIFICATIONS` and the `com.google.android.googlequicksearchbox` package
visibility query that Android 11+ requires for speech recognition.

`npx expo-doctor` reports 21/21 checks passing.

---

## Commands

| Command | Purpose |
| ------- | ------- |
| `npm start` | Start the dev server |
| `npm run android` | Start and open on Android |
| `npm run typecheck` | TypeScript, no emit |
| `npm run lint` | ESLint |
| `npm test` | Jest unit tests (120) |
| `npm run test:rules` | Security rules against the Firestore emulator (25) |
| `npm run test:all` | Both suites |
| `npx expo export --platform android` | Verify the app bundles |

---

## Project layout

```
src/
  app/            expo-router routes — thin screens, no business logic
    (auth)/       login, register, forgot-password
    (tabs)/       home, contacts, history, settings, profile
    emergency/    verification, active, completed
  components/     Button, TextField, Card, Screen, Banner, Loading
  features/       domain logic, grouped by feature (auth/ today)
  services/       external integrations (firebase/ today)
  store/          Zustand stores
  theme/          design tokens
  types/          shared types
  utils/          validation, logger
  hooks/          shared hooks
firestore.rules   Firestore security rules
storage.rules     Cloud Storage security rules
docs/             architecture, firebase, technical limitations
```

Routes live under `src/app/`. Everything else sits outside it, so no module is
ever accidentally interpreted as a route.

---

## Documentation

- [docs/architecture.md](docs/architecture.md) — how the pieces fit together
- [docs/firebase.md](docs/firebase.md) — data model and security rules
- [docs/ml.md](docs/ml.md) — the model, the parity contract, and its limits
- [docs/dataset.md](docs/dataset.md) — what is recorded, how sessions are
  structured, and what a trainable dataset requires
- [docs/threat-detection.md](docs/threat-detection.md) — fusion rules and thresholds
- [docs/privacy.md](docs/privacy.md) — what is collected, and what never is
- [docs/testing.md](docs/testing.md) — what is verified, and what is not
- [docs/technical-limitations.md](docs/technical-limitations.md) — what Expo
  cannot do here, and what was done instead

---

## Licence

MIT — see [LICENSE](LICENSE).

---

## Honest status

Three things do not work, and it matters more that they are stated than hidden.

**1. No motion model is trained.** Training needs recordings from several people
on real hardware. `src/ml/motion/bundledModel.ts` exports `null`, model loading
reports the reason, and the home screen shows motion detection as unavailable.
The full pipeline — recorder, subject-wise splitting, TensorFlow training, weight
export, TypeScript inference — is built and its arithmetic is verified against
NumPy to 1e-9. Only the data is missing.

**2. Automatic emergencies therefore cannot fire.** Escalation requires two
independent modalities by design, and only voice can run. This is the correct
failure mode: with half the evidence missing the system declines to act rather
than lowering its bar. Manual SOS is unaffected and works fully.

**3. Nothing has been run on an Android device.** The bundle compiles, 145 tests
pass, all 28 routes prerender, and the config plugins produce the right
manifest — but no line of this has executed on a phone. Every results table in
`docs/testing.md` is deliberately empty.

### Also worth knowing

- SafeHer cannot send an SMS by itself. Android restricts that to the default
  messaging app, so the composer opens prefilled and you tap send.
- Monitoring runs only while the app is foregrounded. Continuous background
  sensing is impossible in Expo without a native module.
- Account deletion is not offered in-app; removing subcollections reliably needs
  a server-side function.

See [docs/technical-limitations.md](docs/technical-limitations.md) for the API
that blocks each one.

---

## What this project is

SafeHer detects predefined abnormal motion patterns and distress voice keywords,
and combines those signals to identify potential emergency situations.

It is an academic prototype. False positives and false negatives are both
expected. Automatic detection cannot guarantee that an emergency will be
identified. Nobody should rely on it as their only means of personal safety.
