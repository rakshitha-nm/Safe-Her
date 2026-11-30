import {
  MIN_SESSION_SAMPLES,
  SAMPLES_PER_CHUNK,
  SAMPLE_TUPLE_ORDER,
  SAMPLE_TUPLE_WIDTH,
  TRAINING_LABELS,
  TRAINING_LABEL_DESCRIPTIONS,
  flattenSamples,
  fromTuple,
  toTuple,
  unflattenSamples,
  type TrainingSample,
} from '@/types/training';
import { WINDOW_SIZE } from '@/utils/constants';

const SAMPLE: TrainingSample = {
  t: 1_757_000_000_000,
  ax: 0.1,
  ay: -0.2,
  az: 0.97,
  gx: 0.01,
  gy: -0.02,
  gz: 0.03,
};

describe('sample tuples', () => {
  // The wire format exists because Firestore stores field names in every
  // document; seven repeated keys per sample would waste most of the 1 MiB.
  it('round-trips without loss', () => {
    expect(fromTuple(toTuple(SAMPLE))).toEqual(SAMPLE);
  });

  it('uses the documented field order', () => {
    expect(SAMPLE_TUPLE_ORDER).toEqual(['t', 'ax', 'ay', 'az', 'gx', 'gy', 'gz']);
    expect(toTuple(SAMPLE)).toEqual([
      SAMPLE.t, SAMPLE.ax, SAMPLE.ay, SAMPLE.az, SAMPLE.gx, SAMPLE.gy, SAMPLE.gz,
    ]);
  });

  it('has as many positions as declared field names', () => {
    expect(toTuple(SAMPLE)).toHaveLength(SAMPLE_TUPLE_ORDER.length);
  });

  // A chunk must stay comfortably under Firestore's 1 MiB document limit.
  it('keeps a full chunk well inside the Firestore document limit', () => {
    const chunk = {
      index: 0,
      count: SAMPLES_PER_CHUNK,
      width: SAMPLE_TUPLE_WIDTH,
      values: flattenSamples(Array.from({ length: SAMPLES_PER_CHUNK }, () => SAMPLE)),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(chunk)).length;
    expect(bytes).toBeLessThan(1024 * 1024 * 0.5);
  });
});

/**
 * Regression: chunks were written as `samples: SampleTuple[]`, an array of
 * arrays. Firestore has no nested arrays, so every upload died in the client
 * with "Nested arrays are not supported" before reaching the network.
 */
describe('the flattened chunk wire format', () => {
  const SAMPLES: TrainingSample[] = [SAMPLE, { ...SAMPLE, t: SAMPLE.t + 20, ax: -0.5 }];

  it('round-trips a batch of samples', () => {
    expect(unflattenSamples(flattenSamples(SAMPLES))).toEqual(SAMPLES);
  });

  it('holds only numbers, never a nested array', () => {
    const values = flattenSamples(SAMPLES);
    expect(values).toHaveLength(SAMPLES.length * SAMPLE_TUPLE_WIDTH);
    for (const value of values) expect(typeof value).toBe('number');
    expect(values.some(Array.isArray)).toBe(false);
  });

  it('lays samples out in whole rows, in order', () => {
    expect(flattenSamples(SAMPLES).slice(0, SAMPLE_TUPLE_WIDTH)).toEqual(toTuple(SAMPLES[0]));
    expect(flattenSamples(SAMPLES).slice(SAMPLE_TUPLE_WIDTH)).toEqual(toTuple(SAMPLES[1]));
  });

  // A partial row means the chunk was truncated in transit; training on it
  // would silently shift every channel by one position.
  it('refuses a length that is not a whole number of samples', () => {
    expect(() => unflattenSamples([1, 2, 3])).toThrow(/multiple of/);
  });

  it('is empty for no samples', () => {
    expect(flattenSamples([])).toEqual([]);
    expect(unflattenSamples([])).toEqual([]);
  });
});

describe('training labels', () => {
  it('every label has a description the user can act on', () => {
    for (const label of TRAINING_LABELS) {
      expect(TRAINING_LABEL_DESCRIPTIONS[label]).toBeTruthy();
      expect(TRAINING_LABEL_DESCRIPTIONS[label].length).toBeGreaterThan(8);
    }
  });

  it('includes NORMAL, which the false-positive rate is measured against', () => {
    expect(TRAINING_LABELS).toContain('NORMAL');
  });

  it('has no duplicates', () => {
    expect(new Set(TRAINING_LABELS).size).toBe(TRAINING_LABELS.length);
  });
});

describe('minimum session length', () => {
  // A session shorter than one window produces no training examples at all.
  it('is at least one full inference window', () => {
    expect(MIN_SESSION_SAMPLES).toBeGreaterThanOrEqual(WINDOW_SIZE);
  });
});
