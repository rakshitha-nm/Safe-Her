# Threat detection

## What this system claims

SafeHer detects **predefined abnormal motion patterns and distress voice
keywords**, and combines those two signals to identify potential emergency
situations. It does not detect assault. It cannot guarantee that a real emergency
will be identified, and it will sometimes fire when nothing is wrong.

## Pipeline

```
accelerometer + gyroscope          microphone
        |                              |
   ring buffer                  speech recogniser
        |                              |
  128-sample window            keyword matcher
        |                              |
   motion model                 voice prediction
        \                             /
         \___________   ____________ /
                     \ /
              THREAT FUSION ENGINE      <- pure function
                      |
                 threat score
                      |
        NORMAL / SUSPICIOUS / HIGH_RISK / EMERGENCY
                      |
              verification countdown     <- user can cancel
                      |
                  EMERGENCY
```

Inference runs every 500 ms, not per sample. Activities last far longer than the
20 ms sampling period, so classifying at 50 Hz would cost battery for no gain.

## The rule that matters most

**No single model inference can trigger an emergency.** A classifier that is
confidently wrong should be able to raise suspicion, but never to summon help on
its own.

Enforced in `levelFor()`: escalation past `SUSPICIOUS` requires at least
`minModalitiesForEscalation` (default 2) independent modalities above the noise
floor. Motion at score 1.0 with no voice stays `SUSPICIOUS` — asserted directly
in `__tests__/fusionEngine.test.ts`.

### The deliberate-keyword exemption

A person saying "save me" is **not** a model inference. It is closer to pressing
the SOS button with their voice, and treating it as untrustworthy evidence would
make voice detection useless — with no motion model trained, nothing could ever
fire.

So a **verbatim** keyword match may start the countdown on its own, subject to
three constraints:

1. **Verbatim only.** A match accepted with one character of tolerance is still a
   guess, and guesses do not skip the rule (`fuzzyVoice` test).
2. **Capped at `HIGH_RISK`.** One signal is enough to ask "are you safe?", not
   enough to claim the certainty `EMERGENCY` implies. Only corroborated evidence
   reaches `EMERGENCY`.
3. **The countdown still applies.** A misheard word is cancellable, and nothing
   is sent until the countdown expires.

The exemption is configurable — `voiceKeywordTriggersAlone` in
`features/threat/config.ts` — and switching it off restores the strict
two-modality rule.

Manual SOS is the only path that bypasses fusion entirely.

Two further guards:

- **Noise floor.** A modality scoring below 0.35 contributes nothing. Without it,
  two non-signals could accumulate into a signal.
- **Context is a modifier, never evidence.** The late-night weight applies only
  when a sensor modality is already active, so a quiet night cannot drift into
  `SUSPICIOUS` on its own.
- **Voice memory is bounded** to 8 seconds. Without that, a keyword heard a
  minute ago would fuse with unrelated movement now and manufacture a
  two-modality escalation from two unrelated events.

## Scoring

```
score = Σ(modality_score × weight) / Σ(weight of active modalities)
```

Only active modalities contribute to the denominator, so the score means "how
alarming is the evidence we have", not "how much evidence is there".

Default weights: motion 0.4, voice 0.5, context 0.1. Voice is weighted above
motion because a spoken distress keyword is a deliberate act, whereas abnormal
motion has many innocent causes.

## Thresholds

| Level | Default | Meaning |
| ----- | ------- | ------- |
| `SUSPICIOUS` | 0.45 | Noted, shown in the UI. No countdown. |
| `HIGH_RISK` | 0.65 | Starts the verification countdown. |
| `EMERGENCY` | 0.80 | Starts the verification countdown. |

**These thresholds are not validated.** They are conservative starting values,
kept in `src/features/threat/config.ts` so they can be tuned against measured
false-positive rates. Presenting them as scientifically derived would be a
fabrication.

## Verification

Reaching `HIGH_RISK` or `EMERGENCY` starts a countdown (15–60 s, default 20,
user-configurable). The screen shows:

- the remaining seconds and a progress bar,
- **why** it triggered, in plain words ("Possible fall detected", "Heard 'help'"),
- a large cancel button,
- an explicit statement of what happens if the user does nothing.

The remaining time is **recomputed from the trigger timestamp** on every tick and
on app resume, never decremented. A decrementing counter would silently freeze
while the app is suspended, and an alert that should have fired would never
arrive. `__tests__/machine.test.ts` covers this: a countdown checked 90 s after a
30 s deadline reports 0, not a negative or stale value.

Even after the countdown expires, nothing is sent to anyone. The emergency is
recorded and the user is taken to the Active screen, where sending the message is
a further deliberate tap.

## Current behaviour in this build

No motion model is bundled (see [ml.md](ml.md)), so motion contributes nothing.

Voice still works end to end: saying a distress keyword verbatim reaches
`HIGH_RISK`, starts the verification countdown, and becomes an emergency if not
cancelled. Motion, once trained, adds corroboration and unlocks `EMERGENCY`.

## Known weaknesses

- Thresholds are untuned, so the false-positive rate is unmeasured.
- The motion model, once trained, will come from a handful of volunteers
  performing activities they know are being recorded.
- Below Android 13 the recogniser restarts after each utterance, leaving short
  gaps in which a keyword can be missed.
- Monitoring runs only while the app is foregrounded — see
  [technical-limitations.md](technical-limitations.md).
