import {
  INITIAL_SMOOTHER,
  cooldownRemainingMs,
  smooth,
  streakProgress,
  type SmootherState,
} from '@/features/ml/predictionSmoother';
import { DEFAULT_SMOOTHING } from '@/features/ml/smoothingConfig';
import type { MotionClass, MotionPrediction } from '@/ml/motion/types';

const CFG = DEFAULT_SMOOTHING;
const T0 = 1_000_000;

function p(label: MotionClass, score: number): MotionPrediction {
  return {
    label,
    score,
    probabilities: {} as Record<MotionClass, number>,
    windowStart: 0,
    inferenceMs: 1,
  };
}

/** Feeds a sequence, returning the final state and every acceptance. */
function run(
  sequence: [MotionClass, number, number][],
  start: SmootherState = INITIAL_SMOOTHER
) {
  let state = start;
  const accepted: { label: MotionClass; at: number }[] = [];
  for (const [label, score, at] of sequence) {
    const result = smooth(state, p(label, score), CFG, at);
    state = result.state;
    if (result.accepted) accepted.push({ label: result.accepted.label, at });
  }
  return { state, accepted };
}

describe('single predictions never fire', () => {
  // The whole reason this module exists: one confident wrong answer must not
  // reach the threat engine.
  it('does not accept one confident prediction', () => {
    const result = smooth(INITIAL_SMOOTHER, p('FALL', 0.99), CFG, T0);
    expect(result.accepted).toBeNull();
    expect(result.reason).toBe('building');
  });

  it('does not accept two when three are required', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + 500],
    ]);
    expect(accepted).toHaveLength(0);
  });

  it('accepts on the third consecutive confident prediction', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + 500],
      ['FALL', 0.95, T0 + 1000],
    ]);
    expect(accepted).toEqual([{ label: 'FALL', at: T0 + 1000 }]);
  });
});

describe('confidence threshold', () => {
  it('ignores predictions below the minimum', () => {
    const result = smooth(INITIAL_SMOOTHER, p('FALL', CFG.minimumConfidence - 0.01), CFG, T0);
    expect(result.accepted).toBeNull();
    expect(result.reason).toBe('belowConfidence');
  });

  // An uncertain frame is evidence against a consistent event, so it resets.
  it('a low-confidence frame breaks an in-progress run', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + 500],
      ['FALL', 0.4, T0 + 1000],
      ['FALL', 0.95, T0 + 1500],
    ]);
    expect(accepted).toHaveLength(0);
  });
});

describe('NORMAL', () => {
  it('is never accepted, however confident', () => {
    const { accepted } = run([
      ['NORMAL', 1, T0],
      ['NORMAL', 1, T0 + 500],
      ['NORMAL', 1, T0 + 1000],
      ['NORMAL', 1, T0 + 1500],
    ]);
    expect(accepted).toHaveLength(0);
  });

  it('breaks a run in progress', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + 500],
      ['NORMAL', 0.95, T0 + 1000],
      ['FALL', 0.95, T0 + 1500],
    ]);
    expect(accepted).toHaveLength(0);
  });
});

describe('class changes', () => {
  it('restarts the run when the predicted class changes', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + 500],
      ['STRUGGLE_LIKE', 0.95, T0 + 1000],
      ['STRUGGLE_LIKE', 0.95, T0 + 1500],
    ]);
    expect(accepted).toHaveLength(0);
  });

  it('accepts the new class once it reaches its own run', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['STRUGGLE_LIKE', 0.95, T0 + 500],
      ['STRUGGLE_LIKE', 0.95, T0 + 1000],
      ['STRUGGLE_LIKE', 0.95, T0 + 1500],
    ]);
    expect(accepted).toEqual([{ label: 'STRUGGLE_LIKE', at: T0 + 1500 }]);
  });
});

describe('prediction window', () => {
  // Three detections spread over minutes are not a consistent event.
  it('does not let stale predictions accumulate into a run', () => {
    const gap = CFG.predictionWindowMs + 1000;
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + gap],
      ['FALL', 0.95, T0 + gap * 2],
    ]);
    expect(accepted).toHaveLength(0);
  });

  it('accepts when they fall inside the window', () => {
    const { accepted } = run([
      ['FALL', 0.95, T0],
      ['FALL', 0.95, T0 + 1000],
      ['FALL', 0.95, T0 + 2000],
    ]);
    expect(accepted).toHaveLength(1);
  });
});

describe('cooldown', () => {
  const accepting: [MotionClass, number, number][] = [
    ['FALL', 0.95, T0],
    ['FALL', 0.95, T0 + 500],
    ['FALL', 0.95, T0 + 1000],
  ];

  it('suppresses further detections for the cooldown period', () => {
    const first = run(accepting);
    expect(first.accepted).toHaveLength(1);

    const during = run(
      [
        ['FALL', 0.99, T0 + 2000],
        ['FALL', 0.99, T0 + 2500],
        ['FALL', 0.99, T0 + 3000],
      ],
      first.state
    );
    expect(during.accepted).toHaveLength(0);
  });

  it('allows a new detection once the cooldown expires', () => {
    const first = run(accepting);
    const after = T0 + 1000 + CFG.cooldownMs + 1;
    const later = run(
      [
        ['FALL', 0.95, after],
        ['FALL', 0.95, after + 500],
        ['FALL', 0.95, after + 1000],
      ],
      first.state
    );
    expect(later.accepted).toHaveLength(1);
  });

  it('reports the remaining cooldown', () => {
    const { state } = run(accepting);
    expect(cooldownRemainingMs(state, CFG, T0 + 1000)).toBe(CFG.cooldownMs);
    expect(cooldownRemainingMs(state, CFG, T0 + 1000 + CFG.cooldownMs)).toBe(0);
  });
});

describe('reported confidence', () => {
  it('reports the accepting prediction confidence and run length', () => {
    let state = INITIAL_SMOOTHER;
    let accepted = null;
    for (const [label, score, at] of [
      ['FALL', 0.91, T0],
      ['FALL', 0.93, T0 + 500],
      ['FALL', 0.88, T0 + 1000],
    ] as [MotionClass, number, number][]) {
      const result = smooth(state, p(label, score), CFG, at);
      state = result.state;
      if (result.accepted) accepted = result.accepted;
    }
    expect(accepted).not.toBeNull();
    expect(accepted!.consecutive).toBe(3);
    expect(accepted!.confidence).toBeCloseTo(0.88, 6);
  });
});

describe('streakProgress', () => {
  it('runs from 0 to 1 as evidence accumulates', () => {
    expect(streakProgress(INITIAL_SMOOTHER, CFG)).toBe(0);
    let state = INITIAL_SMOOTHER;
    state = smooth(state, p('FALL', 0.95, ), CFG, T0).state;
    expect(streakProgress(state, CFG)).toBeCloseTo(1 / 3, 6);
    state = smooth(state, p('FALL', 0.95), CFG, T0 + 500).state;
    expect(streakProgress(state, CFG)).toBeCloseTo(2 / 3, 6);
  });
});

describe('configuration', () => {
  it('the prediction window must exceed the inference interval', () => {
    // Otherwise a run can never accumulate: each prediction ages out before the
    // next arrives.
    expect(CFG.predictionWindowMs).toBeGreaterThan(500 * CFG.requiredConsecutivePredictions);
  });

  it('requires more than one prediction', () => {
    expect(CFG.requiredConsecutivePredictions).toBeGreaterThan(1);
  });
});
