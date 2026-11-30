# Privacy

Privacy is a design constraint here, not a policy document written after the
fact. The rules below are enforced in code and in Firebase Security Rules, and
each one is testable.

## What SafeHer never does

| Never | Why it holds |
| ----- | ------------ |
| Upload microphone audio while monitoring | Speech is matched against the keyword list in memory (`voiceModel.onResult`) and the transcript is discarded. No code path writes it to disk or network. |
| Upload raw sensor data | Samples live in a fixed-capacity ring buffer that overwrites itself. Nothing persists them. |
| Track location in the background | `expo-location` is configured with `isAndroidBackgroundLocationEnabled: false`, and location is read only inside the emergency workflow. |
| Record audio before an emergency is confirmed | The recorder hook is mounted only on the active-emergency screen, which is unreachable before confirmation. |
| Send model scores or transcripts to contacts | `composeAlertMessage` includes who, when and where only — asserted by a test. |

## What is stored

| Data | Where | Who can read it |
| ---- | ----- | --------------- |
| Profile (name, email, phone) | `users/{uid}` | The user only |
| Trusted contacts | `users/{uid}/contacts/*` | The user only |
| Safety settings | `users/{uid}/settings/preferences` | The user only |
| Emergency events | SQLite, then `users/{uid}/emergencyEvents/*` | The user only |
| Audio evidence | `evidence/{uid}/{eventId}/*` in Storage | The user only |

Passwords are never stored by the app. They exist only inside Firebase
Authentication.

## Local first

Emergency events are written to SQLite **before** any network call. This is a
reliability decision as much as a privacy one: the record survives a dead
network, a killed process and a failed Firebase write. It also means the app
works with no account activity at all until a sync succeeds.

## Evidence

Audio capture is **off by default**. When enabled it records a single 20-second
clip, and only after an emergency has been confirmed.

### Session recording

Recording runs for the **whole duration of a confirmed emergency**, not a fixed
clip, and stops when the user marks themselves safe.

It starts only after confirmation. The recorder is mounted at the app root but
gated on an open emergency event, so there is no code path that records during
monitoring or during the verification countdown — that makes "SafeHer never
records until an emergency is confirmed" a structural property rather than a
promise.

Two consequences worth stating:

- **The microphone is taken from voice detection.** Only one thing can hold it.
  By the time recording starts the recogniser's job is done — the emergency is
  already confirmed — so it releases the mic rather than both failing.
- **Recording stops if the app is backgrounded**, for the same reason detection
  does: Android does not give a backgrounded Expo app the microphone. See
  [technical-limitations.md](technical-limitations.md).

Capped at one hour. An emergency that is never resolved would otherwise record
until the phone runs out of storage, and a phone with no free space cannot write
the emergency record itself — which matters far more than the audio.

### Device-first

The clip is written to app storage (`Paths.document`, not the cache, which the OS
may evict) and recorded on the event **before** any upload is attempted.
Uploading to Cloud Storage is an optional second step.

That ordering is deliberate:

1. **Cloud Storage for Firebase requires the Blaze billing plan** as of
   3 February 2026 — a project on the free Spark plan has no bucket at all, and
   calls return 402/403. Evidence still works fully without one.
2. Audio that never leaves the phone is a stronger privacy position than audio
   uploaded and then protected by rules.
3. An upload failure — no network, no bucket, denied rules — must never lose the
   recording.

Where a bucket does exist, the event records the storage **path**, never a public
download URL. Access is therefore revocable: deleting the object ends access,
which would not be true of a URL already sent to someone.

Local and remote clips coexist. `isRemotePath` tells them apart (local ones are
`file://` URIs) so a clip can be played and deleted wherever it actually lives.

Storage rules cap uploads at 10 MB and require an `audio/*` content type, and
`allow update: if false` means a clip cannot be overwritten — otherwise anyone
holding an unlocked phone could replace a recording with silence.

## Deletion

Contacts and settings can be deleted immediately.

Emergency events can be deleted **24 hours after they are closed**. That delay
resolves a genuine tension: a user has a right to erase their own data, but
someone who takes an unlocked phone must not be able to wipe the record of what
just happened. The delay leaves ordinary cleanup available while removing any
value in deleting an event during or immediately after an incident.

The rule is expressed twice and must match in both places:

- `src/features/evidence/deletionPolicy.ts` — kept free of Firebase imports so it
  can be unit-tested directly (`__tests__/deletionPolicy.test.ts`, 7 cases
  including both sides of the boundary).
- `firestore.rules` — the authority. The client copy exists to give an honest UI,
  not to grant access.

**Account deletion is not offered in the app.** Removing a user's subcollections
reliably requires a server-side function, and a client-side loop that half-
succeeds would leave orphaned data while telling the user it was gone. This is a
known gap, not an oversight.

## What a trusted contact receives

Only what they need to help:

```
SafeHer emergency alert
<name> may need help. Triggered <time>.
https://www.google.com/maps/search/?api=1&query=<lat>,<lng>
Accurate to about <n> m.
Sent by SafeHer, an academic prototype. Please check on them.
```

No threat scores, no detected keyword, no transcript, no evidence link. When
location is unavailable the message says *why* — silence would be worse than an
admission.

Location sharing can be switched off in settings, in which case coordinates are
recorded locally but omitted from the message.

## Permissions

| Permission | Asked when | Used for |
| ---------- | ---------- | -------- |
| Location | First emergency | Recording where an emergency happened |
| Microphone | Voice detection is switched on | Keyword matching on device; evidence after confirmation |
| Notifications | First emergency | Keeping an active emergency visible |
| Send SMS | Automatic alerting is switched on | Texting contacts without opening the messaging app |

`SEND_SMS` is requested at the moment the user enables automatic alerting, not at
launch, so the system prompt arrives with the context that explains it. If it is
refused, the setting stays off and SafeHer keeps using the composer — it never
appears enabled while silently falling back.

Nothing else is requested. There is no contacts-list permission — trusted
contacts are typed in by hand, so SafeHer never reads the device address book.
