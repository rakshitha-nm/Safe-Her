# Firebase

## Services

| Service | Used for | From |
| ------- | -------- | ---- |
| Authentication | Email/password accounts | Phase 1 |
| Cloud Firestore | Profiles, contacts, emergency events | Phase 1 |
| Cloud Storage | Emergency evidence | Phase 8 |
| Cloud Functions | Contact fan-out, signed evidence URLs | Phase 3 |
| Cloud Messaging | Push to guardians who have the app | Phase 3 |

## Data model

Collections marked *planned* do not exist yet and are denied by the rules.

```
users/{userId}                              profile — owner-private
users/{userId}/contacts/{contactId}         planned, Phase 2
users/{userId}/emergencyEvents/{eventId}    planned, Phase 3
users/{userId}/settings/preferences         planned, Phase 2
users/{userId}/devices/{deviceId}           planned, Phase 3 — push tokens

guardianLinks/{linkId}                      planned, Phase 3
alerts/{alertId}                            planned, Phase 3
```

### `users/{userId}` — live

| Field | Type | Notes |
| ----- | ---- | ----- |
| `uid` | string | Equals the document id and the caller's auth uid |
| `name` | string | 2–60 characters |
| `email` | string | |
| `phone` | string | E.164, normalised on write |
| `createdAt` | timestamp | Server-generated |
| `updatedAt` | timestamp | Server-generated |

No credentials are ever stored. Passwords exist only inside Firebase
Authentication.

### Why `alerts` and `guardianLinks` exist

The original specification nests every document under the owning user. That is
correct for privacy, but it leaves **no path for a trusted contact to read
anything** — and notifying trusted contacts is the point of the system.

- `guardianLinks` records that a contact has accepted an invitation and maps them
  to a guardian account.
- `alerts` is a Cloud-Function-written *projection* of one emergency event,
  readable by that event's linked guardians.

An alert carries who, when, where and the threat level. It deliberately omits raw
model scores, the detected keyword, and evidence URLs. A guardian learns that
their person needs help and where they are — not the internals of the detection.
Because only Cloud Functions write it, a compromised client cannot fabricate an
alert against someone else's guardians.

## Security rules

`firestore.rules` and `storage.rules` are in the repository root and deploy with:

```bash
firebase deploy --only firestore:rules,storage:rules
```

The posture is **deny by default**. Each phase adds only the collections it
introduces, so nothing becomes readable before the rules covering it are written.
`allow read, write: if true` appears nowhere.

Phase 1 rules:

- `users/{userId}` — read and write only where `request.auth.uid == userId`
- Creates and updates must satisfy `hasValidProfileShape` and cannot change `uid`,
  so a client cannot write a profile claiming to be someone else
- Deletes are denied; account deletion arrives in Phase 8 via a Cloud Function
  that can also clean up subcollections
- A terminal `match /{document=**} { allow read, write: if false; }` denies
  everything else, including subcollections

Storage denies everything: nothing is uploaded before Phase 8.

Rules are authorisation. The client is never trusted to decide what it may read —
validation in `src/utils/validation.ts` exists for usability, not security, and is
duplicated in the rules where it matters.

## Configuration

The six `EXPO_PUBLIC_FIREBASE_*` values in `.env` are the web app config. They are
not secrets: Firebase ships them to every client by design, and access is
controlled by rules. They are kept out of source control so the repository stays
portable between Firebase projects.

`src/services/firebase/config.ts` validates them at startup and names any that are
missing or still placeholders, so a fresh checkout fails with an instruction
rather than an opaque SDK error.

## Auth persistence

Firebase's React Native build requires explicit persistence; without it the SDK
falls back to in-memory storage and silently signs the user out on every launch.
`getFirebaseAuth()` passes `getReactNativePersistence(AsyncStorage)`.

That function exists only in Firebase's `react-native` build, and TypeScript
resolves `firebase/auth` to the *web* declarations — so the symbol is real at
runtime but invisible to the compiler. `src/types/firebase-auth.d.ts` augments the
module to close the gap, and `getFirebaseAuth()` additionally checks the function
exists at runtime and throws a named error if a future bundler change ever
resolves the web build instead. Silent loss of persistence would otherwise be
invisible until a user complained about being signed out.
