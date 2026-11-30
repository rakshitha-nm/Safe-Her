# Architecture

## Layering

```
        UI  (src/app, src/components)
             |  thin screens: render state, collect input
             v
     Features  (src/features)         Stores  (src/store)
             |  domain logic               |  app state
             v                             v
     Services / ML  (src/services, src/ml)  ->  Firebase, device APIs
```

The rule that keeps this honest: **screens never talk to Firebase directly.** A
screen calls a feature function, which calls a service.

### The rule that emerged from testing

Three separate times, a unit test failed because a pure function lived in a
module that imported Firebase or a native module — Jest cannot transform
Firebase's ESM, and native modules do not exist under Node.

Each time the fix was extraction, not Jest configuration:

| Pure policy | Extracted from | Tested by |
| ----------- | -------------- | --------- |
| `features/evidence/deletionPolicy.ts` | `privacyService` (Firebase) | `deletionPolicy.test.ts` |
| `features/settings/settingsPolicy.ts` | `settingsService` (Firestore) | `settingsPolicy.test.ts` |
| `features/threat/sessionStats.ts` | `safetyStore` (speech module) | `sessionStats.test.ts` |

This is now the standing convention: **decision logic goes in a module that
imports nothing but types.** The I/O wrapper around it can stay untested; the
decision cannot.

## Directory responsibilities

| Directory | Holds | May import |
| --------- | ----- | ---------- |
| `src/app` | Routes and screens | components, features, stores, hooks, theme |
| `src/components` | Reusable presentation | hooks, theme, types |
| `src/features` | Domain logic per feature | services, ml, types, utils |
| `src/services` | External integrations | types, utils |
| `src/ml` | Feature extraction and inference | types, utils |
| `src/store` | Zustand stores | features, services, types |
| `src/database` | SQLite schema and queries | types, utils |
| `src/utils`, `src/types` | Pure helpers and shared types | types only |

## Routing and the auth gate

Routes live in `src/app/`; nothing outside it is a route.

The root layout owns the auth gate and renders one of three things:
`initialising` (nothing, splash still up), `misconfigured` (a setup screen naming
the missing `.env` keys), or a `Stack` whose groups are wrapped in
`Stack.Protected`.

```
Stack
├── Protected  guard={signedIn}     (tabs), emergency, contact, profile, debug, privacy
└── Protected  guard={!signedIn}    (auth)
```

Guarding at the router means no screen performs its own redirect, so signing out
cannot leave a protected route mounted. Sign-in and sign-out perform **no manual
navigation** — changing auth state changes the tree, which avoids racing a
`router.replace` against the guard.

## The emergency spine

```
  SOS pressed  /  countdown expires
        |
        v
  createEmergencyEvent()  --> SQLite, synced = 0     <-- durable before anything else
        |
        +--> notifyEmergencyActive()   (best effort)
        +--> attachLocation()          (10 s cap, records why it failed)
        +--> syncEvent()               (retried from the outbox)
        +--> user taps: SMS composer   (requires a tap; Android allows nothing else)
        +--> useEvidenceRecorder()     (only if enabled, only on this screen)
```

Every step after the local write is independently failable. A dead network, a
denied location permission, or a missing notification permission each degrade
one branch and none of the others. The `synced` column doubles as the outbox:
anything at `0` still needs to reach Firestore, and is retried on launch and
whenever the History tab is focused.

## State machine

`features/emergency/machine.ts` is a pure reducer — no timers, no clocks, no
storage, no Firebase. `now` is an argument. That is what makes all 18 of its
transition tests possible without a device.

Navigation reacts to the machine (`hooks/useEmergencyNavigation.ts`) rather than
the machine driving navigation, so routing stays out of the tested logic.

## Detection pipeline

```
expo-sensors ──> ring buffer ──> 128-sample window ──> features (39) ──> MLP ──┐
                                                                              ├──> fusion ──> level
speech recogniser ──> keyword matcher ──────────────────────────────────────┘
```

`monitoringService` owns the 500 ms inference loop and holds the seam between
the two modalities. Voice detections expire after 8 seconds so a keyword heard a
minute ago cannot fuse with unrelated movement now.

Both models sit behind interfaces (`MotionModel`, `VoiceModel`) so either can be
replaced without touching a screen.

## Stores

| Store | Owns |
| ----- | ---- |
| `authStore` | Session, profile, config errors |
| `contactsStore` | Live contact subscription |
| `settingsStore` | Live settings subscription, optimistic updates |
| `emergencyStore` | Machine state, active event, history, outbox |
| `safetyStore` | Monitoring on/off, capability, session statistics |

Stores hold state; error handling for individual actions lives in the screens
that trigger them, so no store accumulates a second copy of every form's errors.

## Data flow on launch

```
onAuthStateChanged -> authStore.status = signedIn
                          |
                          +-- subscribe contacts (Firestore live)
                          +-- subscribe settings (Firestore live)
                          +-- recover any open emergency (SQLite)
                          +-- load history and flush the outbox
```

The profile is fetched *after* status flips, and a failed profile read is not
treated as a failed sign-in — identity is known from the auth token alone, and
the app must stay usable offline.

## Error handling

Firebase error codes map to actionable messages in one place
(`features/auth/errors.ts`). Sign-in failures are deliberately generic:
distinguishing "no such account" from "wrong password" tells an attacker which
emails are registered.

Configuration errors are caught before Firebase is touched, so an unconfigured
checkout produces one clear instruction rather than an opaque SDK failure.

## Design system

Tokens in `theme/tokens.ts`. Semantic colours (`safe`, `caution`, `critical`)
are separate from the brand accent, so emergency state is never signalled by the
same colour as an ordinary button. `MIN_TOUCH_TARGET` is 48 dp; emergency
controls take a `large` variant at 72 dp, because a person under stress cannot
aim precisely.
