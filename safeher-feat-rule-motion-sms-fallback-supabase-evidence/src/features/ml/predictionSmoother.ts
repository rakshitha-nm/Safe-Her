import type { MotionClass, MotionPrediction } from '@/ml/motion/types';
import type { SmoothingConfig } from '@/features/ml/smoothingConfig';

/**
 * Turns a stream of per-window predictions into occasional accepted detections.
 *
 * A single classifier output must never reach the threat engine. At 2 Hz
 * inference, a model with even a 2% per-window error rate produces a wrong
 * answer about every 25 seconds — enough to make the app unusable. Requiring a
 * consistent run of confident predictions trades a little latency for orders of
 * magnitude fewer false alarms.
 *
 * Pure: every input including the clock is an argument, so the whole state
 * machine is reachable from a test table.
 */

export interface SmootherState {
  /** The class currently accumulating evidence, or null. */
  candidate: MotionClass | null;
  /** Timestamps of the consecutive qualifying predictions for `candidate`. */
  streak: number[];
  /** When a detection was last accepted. Drives the cooldown. */
  lastAcceptedAt: number | null;
  lastAcceptedClass: MotionClass | null;
}

export const INITIAL_SMOOTHER: SmootherState = {
  candidate: null,
  streak: [],
  lastAcceptedAt: null,
  lastAcceptedClass: null,
};

export interface SmoothingResult {
  state: SmootherState;
  /** Non-null only on the tick the run completes. */
  accepted: {
    label: MotionClass;
    /** Mean confidence across the run — more honest than the peak. */
    confidence: number;
    consecutive: number;
  } | null;
  /** Why nothing was accepted. Surfaced in the debug screen. */
  reason:
    | 'accepted'
    | 'belowConfidence'
    | 'normal'
    | 'building'
    | 'cooldown'
    | 'classChanged';
}

/** NORMAL is the absence of a detection, never something to accumulate. */
function isDetectable(label: MotionClass): boolean {
  return label !== 'NORMAL';
}

export function smooth(
  state: SmootherState,
  prediction: MotionPrediction,
  config: SmoothingConfig,
  now: number
): SmoothingResult {
  // Cooldown first: after a detection the same movement usually continues, and
  // re-accepting it every window would restart the emergency flow repeatedly.
  if (state.lastAcceptedAt !== null && now - state.lastAcceptedAt < config.cooldownMs) {
    return { state: { ...state, candidate: null, streak: [] }, accepted: null, reason: 'cooldown' };
  }

  if (!isDetectable(prediction.label)) {
    return { state: { ...state, candidate: null, streak: [] }, accepted: null, reason: 'normal' };
  }

  if (prediction.score < config.minimumConfidence) {
    // A low-confidence window breaks the run rather than being ignored: an
    // uncertain frame is evidence *against* a consistent event.
    return {
      state: { ...state, candidate: null, streak: [] },
      accepted: null,
      reason: 'belowConfidence',
    };
  }

  const changedClass = state.candidate !== null && state.candidate !== prediction.label;
  const previous = changedClass ? [] : state.streak;

  // Drop anything that has aged out of the window, so a slow trickle of
  // detections spread over minutes never accumulates into a run.
  const fresh = previous.filter((t) => now - t <= config.predictionWindowMs);
  const streak = [...fresh, now];

  const next: SmootherState = { ...state, candidate: prediction.label, streak };

  if (streak.length < requiredFor(prediction.label, config)) {
    return { state: next, accepted: null, reason: changedClass ? 'classChanged' : 'building' };
  }

  return {
    state: {
      candidate: null,
      streak: [],
      lastAcceptedAt: now,
      lastAcceptedClass: prediction.label,
    },
    accepted: {
      label: prediction.label,
      confidence: prediction.score,
      consecutive: streak.length,
    },
    reason: 'accepted',
  };
}

/** Consecutive predictions needed to accept `label`. */
export function requiredFor(label: MotionClass, config: SmoothingConfig): number {
  return config.requiredByLabel?.[label] ?? config.requiredConsecutivePredictions;
}

/** Progress toward a detection, for the debug screen's progress indicator. */
export function streakProgress(state: SmootherState, config: SmoothingConfig): number {
  const required = state.candidate
    ? requiredFor(state.candidate, config)
    : config.requiredConsecutivePredictions;
  return Math.min(1, state.streak.length / required);
}

export function cooldownRemainingMs(
  state: SmootherState,
  config: SmoothingConfig,
  now: number
): number {
  if (state.lastAcceptedAt === null) return 0;
  return Math.max(0, config.cooldownMs - (now - state.lastAcceptedAt));
}
