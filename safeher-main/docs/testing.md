# Testing

## Automated

| Suite | Count | What it protects |
| ----- | ----- | ---------------- |
| `machine.test.ts` | 18 | Emergency state transitions, duplicate prevention, countdown derivation |
| `fusionEngine.test.ts` | 20 | No single inference escalates; score bounds swept across the input space |
| `predictionSmoother.test.ts` | 18 | One wrong prediction never reaches the threat engine |
| `motionParity.test.ts` | 22 | TypeScript matches NumPy to 1e-9, MLP and both CNN topologies |
| `keywords.test.ts` | 18 | "helpless" and "stopwatch" do not fire an alarm |
| `voiceScoring.test.ts` | 10 | A missing recogniser confidence is not read as zero |
| `restorePolicy` / `deletionPolicy` / `settingsPolicy` | 30 | Persistence, deletion delay, corrupt-value handling |
| Others | — | Validation, ring buffer, alert wording, training format |
| **Total** | **198** | |

```bash
npm test                                    # unit tests
npm run test:rules                          # 25 rules tests against the emulator
npx tsc --noEmit && npx eslint .            # types and lint
npx expo export --platform android          # bundles
```

Security rules are tested against the **real Firestore emulator**, not mocked: 25
cases covering owner isolation, shape validation, the 24-hour deletion delay, and
deny-by-default for unlisted collections.

## Device testing — results tables

These require hardware and are **not filled in**. Reporting numbers that were
never measured would be worse than reporting none.

### Sensor delivery (Settings → Diagnostics → Sensor debug)

| Condition | Samples | Measured Hz | Longest gap | Date |
| --------- | ------- | ----------- | ----------- | ---- |
| Foreground, screen on | | | | |
| Backgrounded | | | | |
| Screen off | | | | |

### Voice availability (Settings → Diagnostics → Test voice detection)

| Capability | Result | Device | Date |
| ---------- | ------ | ------ | ---- |
| Recogniser available | | | |
| On-device recognition | | | |
| `en-IN` / `hi-IN` / `kn-IN` supported | | | |

### False-alarm rate

Run monitoring through ordinary activity and record every countdown that fired.
This is the number that decides whether the app is usable.

| Activity | Duration | False countdowns | Rate/hour |
| -------- | -------- | ---------------- | --------- |
| Sitting / desk work | | | |
| Walking | | | |
| Running | | | |
| Phone in pocket, stairs | | | |
| Putting the phone down firmly | | | |

### Detection rate

| Staged action | Attempts | Detected | Mean confidence |
| ------------- | -------- | -------- | --------------- |
| Fall (onto a mattress) | | | |
| Sudden movement | | | |
| Struggle-like | | | |
| Spoken "help" | | | |

### Failure paths

| Case | Expected | Observed |
| ---- | -------- | -------- |
| Airplane mode SOS | Event queued locally, syncs on reconnect | |
| Location denied | Event records PERMISSION_DENIED, alert says so | |
| Mic denied | Voice reports unavailable, motion continues | |
| No contacts | Warning shown, event still recorded | |
| App killed mid-countdown | Restored, or reported expired | |
| Notification tap during emergency | Opens the emergency screen, not home | |
| Kill and reopen during active emergency | Emergency restored | |

## Honesty note

Everything above the device section is measured and reproducible. Everything
below it is a protocol, not a result. Do not present the automated counts as
evidence the system detects real danger — they show the code does what it was
specified to do, which is a much narrower claim.
