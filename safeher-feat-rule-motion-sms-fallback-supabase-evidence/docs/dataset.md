# The motion dataset

What SafeHer records to train its motion model, why each part of it is shaped
the way it is, and what a usable dataset has to look like before training means
anything. For the model itself — features, architecture, parity — see
[ml.md](ml.md).

## Purpose

The motion model answers one narrow question, twice a second: **does the last
2.56 seconds of movement look like one of a small set of deliberately performed
abnormal actions?** It is not a validated assault detector and nothing here
should be read as one.

Its output is a single input to the fusion engine, and a weak one by design: a
motion prediction alone can raise the threat level to `SUSPICIOUS` but can never
start an emergency countdown on its own, because `minModalitiesForEscalation` is
2. A classifier can be confidently wrong, so it takes motion *plus* a spoken
distress keyword to escalate. That is the context the dataset exists to serve —
it is training a corroborating signal, not a trigger.

## What one sample is

One fused accelerometer + gyroscope reading, sampled at **50 Hz**:

| Field | Meaning | Unit |
|---|---|---|
| `t` | Timestamp | ms since epoch |
| `ax` `ay` `az` | Acceleration | **g**, gravity included |
| `gx` `gy` `gz` | Rotation rate | **radians/second** |

The units are load-bearing. They are the Expo defaults, and the Python pipeline
must produce features in exactly these units or on-device inference degrades
silently — the model keeps returning confident numbers that are simply wrong.
`__tests__/motionParity.test.ts` is what catches a divergence.

Nothing else is captured. No audio, no location, no contacts, no identifiers
beyond a `subject` string you choose yourself and a device id.

## The seven labels

Threat labels are the four the fusion engine actually scores. The three benign
labels exist to stop ordinary movement being misread as one of them.

| Label | What to perform | Signature over 2.56 s |
|---|---|---|
| `NORMAL` | Sit, stand, type, talk, shift in a chair, ride in a vehicle | Low energy, low variance |
| `WALKING` | Ordinary walking, varied pace, pocket and in-hand | Sustained, **periodic** |
| `RUNNING` | Jogging and sprinting | Sustained, **periodic**, high energy |
| `FALL` | Fall onto a mattress with the phone pocketed — forward, backward, sideways, collapse to knees | Spike **then stillness**; the stillness is what separates a fall from a dropped phone |
| `SUDDEN_MOVEMENT` | One sharp jolt: shove from behind, arm yanked, phone-snatch, violent stop | A single ~1 s spike, then back to normal |
| `STRUGGLE_LIKE` | Sustained irregular thrashing: repeatedly pulling against a grip, twisting, flailing | Many seconds, high energy, **aperiodic** |
| `ABNORMAL` | Catch-all — phone tumbling loose, thrown, spun, shaken erratically | Anything not ordinary and not the above |

`RUNNING` carries no threat weight and is not there to detect anything. Someone
fleeing danger runs, and running is high-energy and sustained — which is
`STRUGGLE_LIKE` unless the model has seen both. The same reasoning applies to
`WALKING`. Dropping either makes struggle detection worse, not cheaper.

`ABNORMAL` absorbs whatever it is given. Keep it small or it becomes the answer
to everything.

## Sessions are the unit

A **session** is one continuous recording of one labelled action. Sessions are
the unit of storage, upload, deletion and — critically — the train/test split.

This is why a session, not a sample, is what you should think about when
recording:

- **A session's label applies to every window in it.** Recording twenty falls in
  one long take labels all the quiet gaps between them as `FALL`.
- **A whole session goes to exactly one split.** A label with only one session
  can never appear in both training and test. It will silently be absent from
  one of them.

That splits recording into two styles:

**Sustained labels** (`NORMAL`, `WALKING`, `RUNNING`) — long continuous
sessions. Every window is honestly that class. Aim for 60 s or more.

**Impulsive labels** (`FALL`, `SUDDEN_MOVEMENT`) — the event lasts about a
second but the window is 2.56 s. Record **many short sessions, one event each**:
roughly 1 s before, the event, then 3 s still afterwards. `MIN_SESSION_SAMPLES`
is 150 (3 s), so a 5–6 s session clears the floor and yields 2–3 honest windows.

### Windows per session

Windows are 128 samples (2.56 s) with 50% overlap, stepping 64 samples:

```
windows = floor((samples - 128) / 64) + 1        for samples >= 128
```

| Session length | Samples | Windows |
|---|---|---|
| 5 s | 250 | 2 |
| 30 s | 1,500 | 22 |
| 60 s | 3,000 | 45 |
| 180 s | 9,000 | 139 |

## Where the data lives

```
in-app recorder  ->  SQLite (on device)  ->  Firestore  ->  CSV on disk
```

### On the device

`src/features/training/trainingService.ts` writes each session to local SQLite
with its metadata: `id`, `userId`, `label`, `subject`, `deviceId`, `createdAt`,
`durationMs`, `sampleCount`, `status`, `uploadedAt`. Recording works offline;
upload is a separate, resumable step.

### In Firestore

```
users/{uid}/trainingSessions/{sessionId}          <- metadata + chunkCount
users/{uid}/trainingSessions/{sessionId}/chunks/0 <- up to 1000 samples
                                          /1
                                          ...
```

Firestore, not Cloud Storage: Storage requires the Blaze billing plan and a
Spark-plan project has no bucket at all.

Samples are stored as fixed-order tuples rather than objects — Firestore stores
every field name in every document, and seven repeated keys per sample would
burn most of the 1 MiB document limit on the strings `"ax"`, `"ay"`, …

Those tuples are written **flattened**:

```json
{ "index": 0, "count": 1000, "width": 7,
  "values": [t, ax, ay, az, gx, gy, gz, t, ax, ...] }
```

Firestore has no nested arrays, so a chunk cannot hold a list of 7-value rows —
`WriteBatch.set()` rejects it in the client before anything reaches the network.
One flat list of `count * width` numbers carries the same data, and the reader
reshapes it. `sampleOrder` on the parent document names the fields once per
session rather than once per sample.

The metadata document is written **first**, with `complete: false`, and flipped
to `true` only after every chunk lands. A download skips incomplete sessions, so
an upload that dies midway is ignored rather than silently training on a partial
recording.

### On disk

`ml-training/src/download_dataset.py` writes one CSV per session:

```
ml-training/data/raw/<LABEL>/<subject>__<sessionId>.csv
```

The header is the `sampleOrder` from Firestore: `t,ax,ay,az,gx,gy,gz`. This
directory is gitignored — it holds real recordings of real people.

**The `<subject>__` prefix is mandatory and load-bearing.** `dataset.py` refuses
a filename without it, because the subject id is what makes a leakage-free split
possible.

## The split, and why `subject` matters

Windows from one person are highly correlated — same gait, same grip, same
pocket — and consecutive windows overlap by 50%, so neighbours are nearly
identical. Splitting windows at random puts near-duplicates on both sides and
reports an accuracy that measures memorisation.

`dataset.py` therefore never splits by row. It splits by group, preferring:

1. **By subject**, when three or more people recorded data. This is the only
   split that estimates behaviour for someone the model has never seen, and the
   only number worth reporting.
2. **By session** otherwise, with a loud warning. A held-out session from the
   same person still avoids window-level leakage, but the claim shrinks to
   *"recognises this person repeating an action"*.

Fewer than three groups is a hard error — there is nothing to hold out.

## From samples to features

Each 128-sample window becomes **39 features**: six statistics (mean, std, min,
max, energy, IQR) for each of the six channels, plus three acceleration-magnitude
features. Magnitude is rotation-invariant, so it survives the phone sitting at a
different angle.

Two details the parity test exists to protect: `numpy.std` defaults to the
*population* standard deviation (ddof = 0), and `numpy.percentile` defaults to
*linear* interpolation. Either one implemented differently in TypeScript shifts
every feature.

## What a usable dataset looks like

| Requirement | Why |
|---|---|
| **All 7 labels present** | The output layer is `len(LABELS)`. A missing class can never be predicted. |
| **3+ sessions per label** | A whole session goes to one split. One session means that label is absent from train or from test. |
| **3+ subjects** | Below this the split falls back to by-session and the metric stops describing generalisation. |
| **~60 s+ per sustained session** | A 5 s session yields 2 windows; a 60 s session yields 45. |
| **Varied phone placement** | Front pocket, back pocket, hand, bag — within each subject, or the model learns pocket position instead of motion. |

A reasonable target is roughly **2,900 windows** — 3 minutes per sustained class,
per person, across three people.

### Reading the metrics honestly

Small datasets produce impressive-looking numbers that mean nothing. Two failure
shapes to recognise in `metrics.json`:

- **False-positive rate 0.0 with false-negative rate 1.0** — the model predicts
  `NORMAL` for everything. It never false-alarms because it never alarms.
- **False-positive rate 1.0 with macro F1 0.0** — the mirror image; everything is
  flagged.

Both score well on *accuracy* when the test set is dominated by one class. Macro
F1 across the full label set is the number to read, and `train.py` computes every
macro average over all seven labels — not just the classes present in the split,
which would inflate it.

## Current state — 8 September 2026

Not yet trainable. Recorded so far:

| | |
|---|---|
| Windows | 16 |
| Sessions | 8 |
| Subjects | 2 (`s01`, `s02`) — below the 3 needed |
| Sessions per label | `NORMAL` 2, `ABNORMAL` 3, `WALKING` 1, `FALL` 1, `SUDDEN_MOVEMENT` 1 |
| Missing entirely | `RUNNING`, `STRUGGLE_LIKE` |

Because `WALKING`, `FALL` and `SUDDEN_MOVEMENT` have one session each, they land
wholly in one split — `FALL` and `WALKING` never reach the training set at all.
The best model so far scores macro F1 **0.127** by predicting `NORMAL`
unconditionally, missing every threat window. No model is bundled in the app.

## Privacy

Training recordings are motion only. They contain no audio, no location, no
message content and no contact details. The `subject` id is a label you choose,
not an identity.

Sessions are readable and deletable only by the user who recorded them
(`firestore.rules`), and `ml-training/data/raw/` is gitignored so recordings are
never committed.

**Known gap:** `deleteSession` in `trainingService.ts` clears only the local
SQLite rows. A session that has already been uploaded stays in Firestore after
being deleted in the app, and has to be removed from the console. CSVs already
downloaded to a PC are outside either reach and are yours to manage.
