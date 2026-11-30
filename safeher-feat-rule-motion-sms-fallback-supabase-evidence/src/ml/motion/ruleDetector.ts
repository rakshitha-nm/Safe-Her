import type { MotionClass, MotionModel, MotionPrediction } from '@/ml/motion/types';
import type { SensorSample } from '@/types/sensor';

/**
 * Rule-based motion detection — the fallback used while no trained model is
 * bundled.
 *
 * It looks at the last few seconds of movement and checks it against three
 * hand-written signatures, using only the acceleration magnitude (g) and the
 * rotation-rate magnitude (rad/s). Both are rotation-invariant, so the rules do
 * not care how the phone sits in a pocket or hand.
 *
 *   FALL             free fall (|a| near 0) followed within a second by a hard
 *                    impact, then stillness.
 *   STRUGGLE_LIKE    sustained violent movement that is *not* rhythmic. The
 *                    rhythm check is what keeps running from matching.
 *   ABNORMAL         violent shaking or twisting, rhythmic or not:
 *                    - shaking: a large share of the window above 3 g (ms01).
 *                      Running's share stays under 15%.
 *                    - twisting: very fast sustained rotation, averaging
 *                      7.5 rad/s or more over the window (ms02). Running
 *                      peaked at 6.7.
 *   SUDDEN_MOVEMENT  one hard spike (shove, snatch, yank) in otherwise calm
 *                    movement.
 *
 * Works on **time**, not sample count. Devices deliver samples far below the
 * requested 50 Hz — the recorded training sessions average ~12 Hz — so a
 * fixed 128-sample window would span anywhere from 2.5 to 10 seconds.
 *
 * The thresholds below were checked against the recorded training sessions
 * (ml-training/data/raw, November 2026): no detections across every NORMAL,
 * WALKING and RUNNING session, and an accepted detection on all 15 violent
 * sessions once the smoother is applied. The shaking and twisting rules were
 * added for the ms01 and ms02 ABNORMAL sessions, which the rhythm check
 * otherwise rejected. That is a sanity check on a
 * small dataset from very few people, not a validation.
 *
 * Pure: no clock reads, no I/O.
 */

export const RULE_CONFIG = {
  /** How much recent movement each check looks at. */
  windowMs: 3000,
  /** Below this much data in the window, say nothing. */
  minimumSpanMs: 2000,
  minimumSamples: 10,

  /** A sample counts as violent if any of these hold. */
  violentHighG: 1.8,
  violentLowG: 0.4,
  violentGyro: 4.0,

  fall: {
    freeFallG: 0.5,
    impactG: 2.5,
    /** The free fall must come at most this long before the impact. */
    freeFallBeforeImpactMs: 1000,
    /** Ignore the bounce straight after impact. */
    settleMs: 300,
    /** Need at least this much time after impact to judge stillness. */
    minimumAfterImpactMs: 800,
    stillAccelStd: 0.25,
    stillGyroMean: 1.5,
  },

  struggle: {
    /** Share of the window spent violent. */
    minimumViolentFraction: 0.35,
    minimumGyroMean: 2.0,
    /**
     * Highest autocorrelation allowed for a 0.25–1 s lag. Running and walking
     * repeat every step and score well above this; thrashing does not.
     */
    maximumPeriodicity: 0.35,
  },

  shaking: {
    hardG: 3.0,
    /** Share of the window above `hardG`. Running peaked at 0.14; ms01 at 0.76. */
    minimumHardFraction: 0.3,
    minimumGyroMean: 2.0,
    /**
     * Sustained rotation alone also counts, whatever the acceleration. The
     * narrowest margin in the rules: running reached 6.7 rad/s, ms02 held 7–11.
     */
    twistGyroMean: 7.5,
  },

  sudden: {
    spikeG: 3.0,
    spikeGyro: 10,
    /** A single jolt — any more violent time than this is not "sudden". */
    maximumViolentFraction: 0.25,
  },

  /**
   * Confidence reported for each rule. Fixed, because a threshold rule has no
   * calibrated probability. Chosen high enough that one accepted detection
   * clears the fusion engine's HIGH_RISK threshold on its own.
   */
  scores: {
    FALL: 0.9,
    STRUGGLE_LIKE: 0.85,
    SUDDEN_MOVEMENT: 0.8,
    ABNORMAL: 0.85,
  },
} as const;

export interface RuleFeatures {
  peakG: number;
  gyroMax: number;
  gyroMean: number;
  violentFraction: number;
  /** Share of the window above RULE_CONFIG.shaking.hardG. */
  hardFraction: number;
  periodicity: number;
}

export interface RuleResult {
  label: MotionClass;
  score: number;
  features: RuleFeatures | null;
}

function magnitude(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

function mean(values: number[]): number {
  let sum = 0;
  for (const v of values) sum += v;
  return values.length ? sum / values.length : 0;
}

function std(values: number[]): number {
  const m = mean(values);
  let sum = 0;
  for (const v of values) sum += (v - m) ** 2;
  return values.length ? Math.sqrt(sum / values.length) : 0;
}

/**
 * Strongest bias-corrected autocorrelation of `values` for lags spanning
 * 0.25–1 s, i.e. step frequencies of 1–4 Hz. Near 1 means strongly rhythmic.
 */
export function periodicity(values: number[], sampleIntervalMs: number): number {
  const n = values.length;
  const m = mean(values);
  const x = values.map((v) => v - m);
  let energy = 0;
  for (const v of x) energy += v * v;
  if (energy < 1e-9) return 0;

  const lo = Math.max(1, Math.round(250 / sampleIntervalMs));
  const hi = Math.min(Math.max(2, Math.round(1000 / sampleIntervalMs)), n - 2);

  let best = 0;
  for (let lag = lo; lag <= hi; lag += 1) {
    let sum = 0;
    for (let i = 0; i + lag < n; i += 1) sum += x[i] * x[i + lag];
    best = Math.max(best, (sum / energy) * (n / (n - lag)));
  }
  return best;
}

function isFall(t: number[], a: number[], g: number[]): boolean {
  const c = RULE_CONFIG.fall;

  let impact = -1;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    if (a[i] >= c.impactG) {
      impact = i;
      break;
    }
  }
  if (impact < 0) return false;

  let freeFall = false;
  for (let i = 0; i < impact; i += 1) {
    if (a[i] <= c.freeFallG && t[i] >= t[impact] - c.freeFallBeforeImpactMs) {
      freeFall = true;
      break;
    }
  }
  if (!freeFall) return false;
  if (t[t.length - 1] - t[impact] < c.minimumAfterImpactMs) return false;

  const afterA: number[] = [];
  const afterG: number[] = [];
  for (let i = impact + 1; i < a.length; i += 1) {
    if (t[i] > t[impact] + c.settleMs) {
      afterA.push(a[i]);
      afterG.push(g[i]);
    }
  }
  if (afterA.length < 3) return false;

  return std(afterA) < c.stillAccelStd && mean(afterG) < c.stillGyroMean;
}

/**
 * Classifies the most recent `RULE_CONFIG.windowMs` of `samples`.
 *
 * `samples` must be oldest-to-newest; anything older than the window is
 * ignored, so the caller can pass the whole sensor buffer.
 */
export function detectMotion(samples: SensorSample[]): RuleResult {
  const none: RuleResult = { label: 'NORMAL', score: 0, features: null };
  if (samples.length === 0) return none;

  const end = samples[samples.length - 1].t;
  const recent = samples.filter((s) => s.t > end - RULE_CONFIG.windowMs);
  if (recent.length < RULE_CONFIG.minimumSamples) return none;

  const span = recent[recent.length - 1].t - recent[0].t;
  if (span < RULE_CONFIG.minimumSpanMs) return none;

  const t = recent.map((s) => s.t);
  const a = recent.map((s) => magnitude(s.ax, s.ay, s.az));
  const g = recent.map((s) => magnitude(s.gx, s.gy, s.gz));

  let violent = 0;
  let hard = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] > RULE_CONFIG.shaking.hardG) hard += 1;
    if (
      a[i] > RULE_CONFIG.violentHighG ||
      a[i] < RULE_CONFIG.violentLowG ||
      g[i] > RULE_CONFIG.violentGyro
    ) {
      violent += 1;
    }
  }

  const features: RuleFeatures = {
    peakG: Math.max(...a),
    gyroMax: Math.max(...g),
    gyroMean: mean(g),
    violentFraction: violent / a.length,
    hardFraction: hard / a.length,
    periodicity: periodicity(a, span / (a.length - 1)),
  };

  const { scores, struggle, shaking, sudden } = RULE_CONFIG;

  if (isFall(t, a, g)) return { label: 'FALL', score: scores.FALL, features };

  if (
    features.violentFraction >= struggle.minimumViolentFraction &&
    features.gyroMean >= struggle.minimumGyroMean &&
    features.periodicity < struggle.maximumPeriodicity
  ) {
    return { label: 'STRUGGLE_LIKE', score: scores.STRUGGLE_LIKE, features };
  }

  if (
    (features.hardFraction >= shaking.minimumHardFraction &&
      features.gyroMean >= shaking.minimumGyroMean) ||
    features.gyroMean >= shaking.twistGyroMean
  ) {
    return { label: 'ABNORMAL', score: scores.ABNORMAL, features };
  }

  if (
    (features.peakG >= sudden.spikeG || features.gyroMax >= sudden.spikeGyro) &&
    features.violentFraction <= sudden.maximumViolentFraction
  ) {
    return { label: 'SUDDEN_MOVEMENT', score: scores.SUDDEN_MOVEMENT, features };
  }

  return { ...none, features };
}

const LABELS: MotionClass[] = ['NORMAL', 'FALL', 'SUDDEN_MOVEMENT', 'STRUGGLE_LIKE', 'ABNORMAL'];

/** Adapts the rules to the same interface as the trained model. */
class RuleMotionModel implements MotionModel {
  readonly id = 'motion-rules-v1';
  /** Not a fixed sample count — the rules slice by time. See detectMotion. */
  readonly windowSize = 0;
  readonly isLoaded = true;
  readonly labels = LABELS;

  async load(): Promise<void> {}

  async predict(window: SensorSample[]): Promise<MotionPrediction> {
    const startedAt = Date.now();
    const result = detectMotion(window);

    const probabilities = {} as Record<MotionClass, number>;
    for (const label of LABELS) probabilities[label] = label === result.label ? result.score : 0;
    if (result.label === 'NORMAL') probabilities.NORMAL = 1;

    return {
      label: result.label,
      score: result.label === 'NORMAL' ? 1 : result.score,
      probabilities,
      windowStart: window[0]?.t ?? 0,
      inferenceMs: Date.now() - startedAt,
    };
  }

  dispose(): void {}
}

export const ruleMotionModel = new RuleMotionModel();
