import { smooth, INITIAL_SMOOTHER } from '@/features/ml/predictionSmoother';
import { RULE_SMOOTHING } from '@/features/ml/smoothingConfig';
import { detectMotion, periodicity, ruleMotionModel } from '@/ml/motion/ruleDetector';
import type { SensorSample } from '@/types/sensor';

/** Deterministic pseudo-random numbers, so the struggle fixture is stable. */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

type Shape = (seconds: number, i: number) => Omit<SensorSample, 't'>;

/** `durationS` seconds of samples at `hz`, shaped by `shape`. */
function signal(durationS: number, hz: number, shape: Shape, start = 1_000_000): SensorSample[] {
  const out: SensorSample[] = [];
  const n = Math.round(durationS * hz);
  for (let i = 0; i < n; i += 1) {
    out.push({ t: start + Math.round((i * 1000) / hz), ...shape(i / hz, i) });
  }
  return out;
}

const still: Shape = () => ({ ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0 });

function concat(...parts: [number, Shape][]): (hz: number) => SensorSample[] {
  return (hz) => {
    const out: SensorSample[] = [];
    let start = 1_000_000;
    for (const [duration, shape] of parts) {
      const piece = signal(duration, hz, shape, start);
      out.push(...piece);
      start = piece[piece.length - 1].t + Math.round(1000 / hz);
    }
    return out;
  };
}

// Real devices deliver ~12 Hz despite asking for 50, so every rule is checked at both.
const RATES = [12.5, 50];

describe('detectMotion', () => {
  it.each(RATES)('ignores a phone lying still (%s Hz)', (hz) => {
    expect(detectMotion(signal(4, hz, still)).label).toBe('NORMAL');
  });

  it.each(RATES)('ignores ordinary walking (%s Hz)', (hz) => {
    const walking: Shape = (s) => ({
      ax: 0.1 * Math.sin(2 * Math.PI * 2 * s),
      ay: 0,
      az: 1 + 0.3 * Math.sin(2 * Math.PI * 2 * s),
      gx: 1,
      gy: 0,
      gz: 0,
    });
    expect(detectMotion(signal(4, hz, walking)).label).toBe('NORMAL');
  });

  // Running is violent but rhythmic. Calling it a struggle would start the
  // countdown on every jog.
  it.each(RATES)('does not call rhythmic running a struggle (%s Hz)', (hz) => {
    const running: Shape = (s) => ({
      ax: 0,
      ay: 0,
      az: 1 + 1.6 * Math.sin(2 * Math.PI * 2.7 * s),
      gx: 3 + 2 * Math.sin(2 * Math.PI * 2.7 * s),
      gy: 0,
      gz: 0,
    });
    const result = detectMotion(signal(4, hz, running));
    expect(result.label).not.toBe('STRUGGLE_LIKE');
    expect(result.features!.periodicity).toBeGreaterThan(0.35);
  });

  it.each(RATES)('detects sustained irregular thrashing as a struggle (%s Hz)', (hz) => {
    const rand = lcg(42);
    const thrash: Shape = () => ({
      ax: (rand() - 0.5) * 6,
      ay: (rand() - 0.5) * 6,
      az: (rand() - 0.5) * 6,
      gx: (rand() - 0.5) * 12,
      gy: (rand() - 0.5) * 12,
      gz: (rand() - 0.5) * 12,
    });
    expect(detectMotion(signal(4, hz, thrash)).label).toBe('STRUGGLE_LIKE');
  });

  // The ms01 pattern: hard, sustained, rhythmic shaking. The rhythm check
  // rejects it as a struggle, so intensity has to catch it.
  it.each(RATES)('detects violent rhythmic shaking (%s Hz)', (hz) => {
    const shaking: Shape = (s) => ({
      ax: 5 * Math.sin(2 * Math.PI * 3 * s),
      ay: 0,
      az: 1,
      gx: 5 + Math.sin(2 * Math.PI * 3 * s),
      gy: 0,
      gz: 0,
    });
    const result = detectMotion(signal(4, hz, shaking));
    expect(result.label).toBe('ABNORMAL');
    expect(result.features!.periodicity).toBeGreaterThan(0.35);
  });

  // The ms02 pattern: moderate force but very fast sustained rotation.
  it.each(RATES)('detects violent rhythmic twisting (%s Hz)', (hz) => {
    const twisting: Shape = (s) => ({
      ax: 1.2 * Math.sin(2 * Math.PI * 2 * s),
      ay: 0,
      az: 1,
      gx: 9 + 2 * Math.sin(2 * Math.PI * 2 * s),
      gy: 0,
      gz: 0,
    });
    expect(detectMotion(signal(4, hz, twisting)).label).toBe('ABNORMAL');
  });

  it.each(RATES)('detects free fall, impact, then stillness as a fall (%s Hz)', (hz) => {
    const freeFall: Shape = () => ({ ax: 0, ay: 0, az: 0.05, gx: 2, gy: 0, gz: 0 });
    const impact: Shape = () => ({ ax: 2, ay: 1, az: 4, gx: 6, gy: 0, gz: 0 });
    const samples = concat([0.8, still], [0.3, freeFall], [0.1, impact], [1.5, still])(hz);
    expect(detectMotion(samples).label).toBe('FALL');
  });

  it.each(RATES)('does not call it a fall while the phone is still moving after impact (%s Hz)', (hz) => {
    const freeFall: Shape = () => ({ ax: 0, ay: 0, az: 0.05, gx: 2, gy: 0, gz: 0 });
    const impact: Shape = () => ({ ax: 2, ay: 1, az: 4, gx: 6, gy: 0, gz: 0 });
    const shaking: Shape = (s) => ({ ax: Math.sin(40 * s), ay: 0, az: 1, gx: 3, gy: 0, gz: 0 });
    const samples = concat([0.8, still], [0.3, freeFall], [0.1, impact], [1.5, shaking])(hz);
    expect(detectMotion(samples).label).not.toBe('FALL');
  });

  it.each(RATES)('detects a single hard jolt as sudden movement (%s Hz)', (hz) => {
    const jolt: Shape = () => ({ ax: 3.5, ay: 1, az: 1, gx: 2, gy: 0, gz: 0 });
    const samples = concat([1.5, still], [0.1, jolt], [1.5, still])(hz);
    expect(detectMotion(samples).label).toBe('SUDDEN_MOVEMENT');
  });

  it('says nothing until it has enough data', () => {
    expect(detectMotion([]).label).toBe('NORMAL');
    const jolt: Shape = () => ({ ax: 5, ay: 0, az: 1, gx: 15, gy: 0, gz: 0 });
    expect(detectMotion(signal(1, 50, jolt)).label).toBe('NORMAL');
  });

  it('only looks at the most recent window', () => {
    const jolt: Shape = () => ({ ax: 3.5, ay: 1, az: 1, gx: 2, gy: 0, gz: 0 });
    // The jolt is 6 s old — outside the 3 s window.
    const samples = concat([1, still], [0.1, jolt], [6, still])(50);
    expect(detectMotion(samples).label).toBe('NORMAL');
  });
});

describe('periodicity', () => {
  it('is high for a sine and zero for a constant', () => {
    const sine = Array.from({ length: 50 }, (_, i) => Math.sin((2 * Math.PI * i) / 10));
    expect(periodicity(sine, 50)).toBeGreaterThan(0.8);
    expect(periodicity(new Array(50).fill(1), 50)).toBe(0);
  });
});

describe('ruleMotionModel', () => {
  it('reports NORMAL with full confidence when nothing matches', async () => {
    const prediction = await ruleMotionModel.predict(signal(4, 50, still));
    expect(prediction.label).toBe('NORMAL');
    expect(prediction.score).toBe(1);
  });
});

describe('RULE_SMOOTHING', () => {
  const pred = (label: 'FALL' | 'STRUGGLE_LIKE', score: number) => ({
    label,
    score,
    probabilities: {} as never,
    windowStart: 0,
    inferenceMs: 0,
  });

  function ticksToAccept(label: 'FALL' | 'STRUGGLE_LIKE', score: number): number {
    let state = INITIAL_SMOOTHER;
    for (let i = 1; i <= 10; i += 1) {
      const result = smooth(state, pred(label, score), RULE_SMOOTHING, 1_000_000 + i * 500);
      if (result.accepted) return i;
      state = result.state;
    }
    return Infinity;
  }

  it('accepts a fall after two checks and a struggle after three', () => {
    expect(ticksToAccept('FALL', 0.9)).toBe(2);
    expect(ticksToAccept('STRUGGLE_LIKE', 0.85)).toBe(3);
  });

  it('accepts every rule score', () => {
    expect(ticksToAccept('STRUGGLE_LIKE', 0.8)).toBeLessThan(Infinity);
  });
});
