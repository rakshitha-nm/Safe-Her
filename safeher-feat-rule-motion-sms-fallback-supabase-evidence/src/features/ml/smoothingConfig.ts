import type { MotionClass } from '@/ml/motion/types';

/**
 * Prediction smoothing parameters.
 *
 * Kept here rather than inline so they can be tuned against a measured
 * false-positive rate, and so the numbers appear once. None of these are
 * validated — they are conservative starting values.
 */
export interface SmoothingConfig {
  /** Predictions below this are treated as no detection at all. */
  minimumConfidence: number;
  /** How many consecutive qualifying predictions are needed to accept a class. */
  requiredConsecutivePredictions: number;
  /** Per-class overrides of `requiredConsecutivePredictions`. */
  requiredByLabel?: Partial<Record<MotionClass, number>>;
  /**
   * A prediction older than this stops counting toward the run. At 500 ms
   * inference this must exceed the interval or a run can never accumulate.
   */
  predictionWindowMs: number;
  /** After accepting a class, ignore further detections for this long. */
  cooldownMs: number;
}

export const DEFAULT_SMOOTHING: SmoothingConfig = {
  minimumConfidence: 0.7,
  requiredConsecutivePredictions: 3,
  predictionWindowMs: 4000,
  cooldownMs: 30_000,
};

/**
 * Smoothing for the rule-based detector (ml/motion/ruleDetector.ts).
 *
 * A fall's signature — impact followed by stillness — is only in view for a
 * couple of checks, so two are enough. Struggle and sudden-movement need three:
 * with two, a burst of running was accepted as a struggle in the recorded
 * sessions; with three it was not.
 */
export const RULE_SMOOTHING: SmoothingConfig = {
  minimumConfidence: 0.7,
  requiredConsecutivePredictions: 3,
  requiredByLabel: { FALL: 2 },
  predictionWindowMs: 4000,
  cooldownMs: 30_000,
};
