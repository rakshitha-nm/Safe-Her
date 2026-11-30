# Technical limitations

Every limitation here was verified against documentation or measured on this
machine, and each states what SafeHer does instead. Nothing is worked around by
simulating behaviour the app does not have.

The project constraint that produces most of this list: **the app must remain
within Expo and React Native.** No Kotlin, no Java, no Android Studio, no custom
native modules. Third-party libraries that ship their own native code and an
Expo config plugin are acceptable, because the project writes none of it.

---

## 1. Continuous background sensor monitoring is not possible

**Status:** unresolved by design. Scope reduced. Revisit in Phase 4.

Android does not deliver accelerometer or gyroscope updates to an app that is
backgrounded, and `expo-sensors` exposes no way around it. Expo's own engineering
blog documents hitting this exact wall while building an activity tracker and
resolving it by writing a custom Expo Module wrapping Android's `SensorManager` —
precisely what this project may not do.

There is one workaround available without native code: `expo-location`'s
background task, configured with `foregroundService` and
`killServiceOnDestroy: false`, keeps the app's process alive behind a persistent
notification. Because apps with a foreground service are exempt from Android's
background sensor throttling, sensor delivery *may* continue. This is plausible
but undocumented, and OEM battery managers (Xiaomi, Oppo, Vivo, Samsung) are known
to terminate such services regardless.

**What SafeHer does:** sampling runs only while the app is foregrounded, and the
app says so rather than implying continuous protection.

The measuring instrument is built and shipped: **Settings → Diagnostics → Open
sensor debug** reports sample count, measured rate, count of gaps over one
second, longest gap, and time spent backgrounded. Running it is a device task and
has not been performed in this repository — no Android hardware was available
during development, and reporting numbers that were never measured would be
worse than reporting none.

**To run the spike:** start sampling, note the sample count, background the app
or lock the screen for ~60 s, return, and compare. Record the result in the table
below.

| Condition | Samples | Measured Hz | Longest gap | Date |
| --------- | ------- | ----------- | ----------- | ---- |
| Foreground, screen on | *not yet measured* | | | |
| Backgrounded, screen on | *not yet measured* | | | |
| Screen off | *not yet measured* | | | |

If the sample count barely advances and the longest gap tracks the time spent
backgrounded, Android stopped delivery — the expected result, and the evidence
for the scope statement above.

**Future scope:** fully autonomous detection with the app closed requires a custom
Expo Module over `SensorManager`, plus a `BOOT_COMPLETED` receiver to survive
reboot.

---

## 2. Push notifications cannot reach trusted contacts

**Status:** resolved by design change.

The specification calls for FCM to notify trusted contacts. Push notifications
only reach devices running the app, and a trusted contact is typically a parent or
friend who will never install SafeHer. Taken literally, the emergency workflow
would end in a message nobody receives.

Automatic SMS is not available either. `expo-sms` opens the system composer and
requires the user to tap send, and Android restricts the `SEND_SMS` permission to
default SMS handlers. A gateway such as Twilio would work but is a paid API, which
the project excludes.

**What SafeHer does**, in priority order:

1. **Automatic SMS** — when the user enables it, `expo-android-sms-sender` sends
   to every alertable contact the moment an emergency is confirmed, with no
   interaction. Requires the `SEND_SMS` runtime permission, which is requested at
   the moment the setting is switched on rather than at launch.
2. **SMS composer** — the fallback whenever automatic sending is off,
   unsupported by the build, or the permission was refused. Prefilled, one tap.
3. **Email / push** — would need Cloud Functions (Blaze) or contacts installing
   the app. Neither is required, and nothing depends on them.

### 3. What actually constrains automatic SMS

- **Google Play will not publish it.** Play policy blocks `SEND_SMS` unless the
  app is the default SMS handler or has been granted a written exception. This
  does not affect an academic build installed directly from an APK, but SafeHer
  in its current form could not be listed on Play without that exception.
- **Android only.** iOS has no equivalent API.
- **It costs money and cannot be undone.** The setting is therefore off by
  default, a corrupt stored value can never resolve to "on" (asserted by test),
  and the verification countdown remains the point at which a false positive is
  cancelled before anything is sent.
- **Once per event.** The sending hook records the event id it acted on, so a
  re-render or a return to the screen cannot send a second round of messages.

---

## 3. Neither TensorFlow.js nor ONNX Runtime is cleanly Expo-compatible

**Status:** resolved by substitution.

- `@tensorflow/tfjs-react-native` depends on `expo-gl` and `expo-gl-cpp`. The
  latter no longer ships in modern Expo, making the adapter effectively unusable
  on SDK 57.
- `onnxruntime-react-native` is maintained (1.24.3) but ships no valid Expo config
  plugin; `npx expo prebuild` fails on it and it requires hand-edited Gradle files.

The specification permits either "only where compatible with the Expo
architecture". Neither is.

**What SafeHer does:** the motion model is trained in Python with TensorFlow and
scikit-learn exactly as specified, then its weights are exported to JSON and the
forward pass is implemented in TypeScript behind a `MotionModel` interface. A
windowed activity classifier is on the order of 10^5 multiply-accumulates per
inference at roughly 1 Hz, which is trivial for JavaScript.

This is not a downgrade. It removes every native dependency from the ML path, runs
in Expo Go, works fully offline, and — because both sides are deterministic — the
TypeScript output can be asserted equal to the Python output to 1e-6 in a unit
test. Feature extraction is mirrored on both sides and covered by a parity test,
since divergent preprocessing is the most common way an on-device ML port fails
silently.

**Future scope:** `onnxruntime-react-native` behind the same interface once its
Expo config plugin is fixed.

---

## 4. Speech recognition requires a development build and Android 13+

**Status:** accepted, with runtime degradation.

`expo-speech-recognition` (the unscoped package — the `@jamsch/` scope is the
abandoned earlier name, whose newest release predates SDK 53) wraps Android's
`SpeechRecognizer` and ships a config plugin, so it cannot run in Expo Go. Its documentation states that both
**continuous** recognition and **on-device** recognition require **Android 13 or
newer**; below that, recognition is network-dependent and non-continuous.
On-device language models must also be downloaded per locale via
`androidTriggerOfflineModelDownload()`, and locale availability differs by device —
Kannada (`kn-IN`) in particular is not guaranteed.

**What SafeHer does:** feature-detects at runtime rather than assuming. The probe
is shipped at **Settings → Diagnostics → Test voice detection**, and reports
whether a recogniser exists, whether on-device recognition is supported, the
Android API level, and which of the user's chosen languages the device actually
reports. Where continuous recognition is unavailable the recogniser is restarted
after each utterance, and the screen says so rather than implying gapless
listening.

Below Android 13 the restart loop leaves short gaps between utterances. That is a
real detection hole, not a cosmetic one, and it is stated in the UI.

**Measured on a device:** *not yet run — no Android hardware was available during
development.* Record the result here:

| Capability | Result | Device | Date |
| ---------- | ------ | ------ | ---- |
| Recogniser available | *not yet measured* | | |
| On-device recognition | *not yet measured* | | |
| `en-IN` supported | *not yet measured* | | |
| `hi-IN` supported | *not yet measured* | | |
| `kn-IN` supported | *not yet measured* | | |

**Future scope:** a bundled offline keyword-spotting model would remove the
Android version floor and the locale dependency entirely.

---

## 5. Always-on hotword detection is not possible

**Status:** out of scope.

Detecting a spoken keyword with the screen off and the app closed — as Google
Assistant does — requires a native audio foreground service and a dedicated
wake-word engine. Android's `SpeechRecognizer` is not designed for indefinite
listening and will time out.

**What SafeHer does:** voice detection runs only while monitoring is active and
the app is in the state established by limitation 1.

---

## 6. TensorFlow does not support this machine's Python

**Status:** resolved by environment change.

The development machine runs Python 3.14.6, for which TensorFlow publishes no
wheel — `pip index versions tensorflow` returns no matching distribution.
scikit-learn, NumPy 2.5.1 and Pandas 3.0.5 are all available.

**What SafeHer does:** `ml-training/` uses a dedicated Python 3.12 virtual
environment, documented in `docs/ml.md` when Phase 5 begins. The mobile app is
unaffected — it never runs Python.

---

## 7. Cloud Functions require the Firebase Blaze plan

**Status:** open. Decided at Phase 3.

Deploying Cloud Functions requires the pay-as-you-go Blaze plan and a card on
file, although this project's usage sits well inside the free quota.

**What SafeHer does:** contact fan-out sits behind a `NotificationDispatcher`
interface with two implementations — one server-side (Cloud Function) and one
client-side. The server-side path is preferred, because it lets alert documents be
written by a trusted context rather than by a client that could forge them. If
Blaze is unavailable, the client-side path is used and the weakened trust boundary
is documented here.

---

## 8. Background monitoring is foreground-only

**Status:** unresolved by design. Scope stated in the UI, not just here.

The specification asks for detection to continue after the user leaves the app or
locks the screen. **This is not possible within Expo.** Android does not deliver
accelerometer or gyroscope events to a backgrounded app, and `expo-sensors`
exposes no way around it. Expo's own engineering blog documents solving exactly
this by writing a custom Expo Module over `SensorManager` — the one thing this
project may not do.

Microphone capture is subject to the same restriction.

**What SafeHer does instead:**

| Capability | Works |
| ---------- | ----- |
| Detection while SafeHer is on screen | yes |
| Manual SOS at any time the app is open | yes |
| Notification when a countdown starts | yes — so a user who switched apps *within* the same session is told |
| Emergency state surviving app kill / reload | yes — persisted, restored on launch |
| Notification tap opening the emergency screen | yes |
| Detection with the app backgrounded | **no** |
| Audio recording with the app backgrounded | **no** — same restriction |
| Detection with the screen locked | **no** |
| Detection with the app closed | **no** |

The boundary is stated in three places rather than hidden: on the Safe Mode
setup screen under "What Safe Mode cannot do", on the home screen whenever
monitoring is active, and here.

**Partially available workaround, not implemented:** `expo-location`'s background
task with `foregroundService` and `killServiceOnDestroy: false` keeps the process
alive behind a persistent notification, and foreground-service apps are exempt
from Android's background sensor throttling. Whether sensor delivery actually
continues is undocumented and OEM battery managers frequently kill such services
anyway. It is not shipped because a safety feature that works on some phones and
silently fails on others is worse than one whose limits are stated.

**Future scope:** a custom Expo Module over `SensorManager`, plus a
`BOOT_COMPLETED` receiver to survive reboot.

## 9. Cloud Storage requires a paid plan

**Status:** resolved — evidence no longer depends on it.

Since **3 February 2026**, Cloud Storage for Firebase requires the Blaze plan.
Creating or keeping a bucket needs a linked billing account regardless of usage;
Spark projects have no bucket and receive 402/403 on any call.

**What SafeHer does:** evidence is stored on the device and only *optionally*
uploaded. A project on the free plan gets the complete feature — record, store,
play back, list, delete — with the clip never leaving the phone. When a bucket
does exist, the upload runs as a second step and a failure is reported as a
normal state rather than an error.

Blaze's "Always Free" tier (5 GB storage) would cost nothing for this project's
usage, so enabling it is also viable — but nothing requires it.

## 10. Native modules must never be imported at module scope

**Status:** resolved by convention.

`expo-notifications` and `expo-speech-recognition` both throw on import in Expo
Go. Because both were reached from the root layout, a module-scope import took
the **entire app** down on launch — a whole-app crash caused by one optional
detector being unavailable.

**What SafeHer does:** both are loaded lazily behind a guarded `require`, cached
after the first attempt, and every entry point tolerates their absence by
reporting a reason. `notificationsAvailable()` and `VoiceAvailability.blockedReason`
carry that reason into the UI.

This is now a standing rule alongside the pure-policy convention in
[architecture.md](architecture.md): **a module that may be missing at runtime is
required lazily, and its absence is a reportable state, not an exception.**

## Summary

| # | Limitation | Resolution |
| - | ---------- | ---------- |
| 1 | Background sensor sampling | Scope reduced; measured in Phase 4 |
| 2 | Push cannot reach contacts | Automatic SMS, composer fallback |
| 3 | TFJS / ONNX incompatible | TypeScript inference from exported weights |
| 4 | Speech needs dev build, Android 13+ | Runtime feature detection, degrades |
| 5 | Always-on hotword | Out of scope |
| 6 | TensorFlow vs Python 3.14 | Separate Python 3.12 environment |
| 7 | Cloud Functions need Blaze | Dispatcher interface, decided in Phase 3 |
| 8 | No background sensor access | Foreground-only detection, stated in the UI |
| 9 | Cloud Storage needs Blaze | Evidence device-first; training data to Firestore |
| 10 | Native modules crash on import in Expo Go | Lazy `require`, absence is a reportable state |
