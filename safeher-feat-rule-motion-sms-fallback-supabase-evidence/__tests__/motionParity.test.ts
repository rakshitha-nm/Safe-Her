import cnnCases from './fixtures/parityCnnCases.json';
import cnnModel from './fixtures/parityCnnModel.json';
import cnnFlattenCases from './fixtures/parityCnnFlattenCases.json';
import cnnFlattenModel from './fixtures/parityCnnFlattenModel.json';
import mlpCases from './fixtures/parityMlpCases.json';
import mlpModel from './fixtures/parityMlpModel.json';

import { forward, normalise, validateModel } from '@/ml/motion/network';
import type { SerialisedModel } from '@/ml/motion/types';
import { CHANNEL_COUNT, extractFeatures, FEATURE_COUNT } from '@/ml/preprocessing/features';
import type { SensorSample } from '@/types/sensor';
import { WINDOW_SIZE } from '@/utils/constants';

/**
 * Cross-language parity.
 *
 * The Python trainer and the TypeScript app must agree exactly, or the model
 * receives input it was never trained on and degrades with no visible error.
 * Fixtures come from ml-training/src/make_parity_fixture.py.
 *
 * Both model shapes are covered. The CNN matters most: convolution and pooling
 * are the operations most likely to diverge between NumPy and hand-written
 * TypeScript, through an off-by-one in the valid-padding window count or a
 * differently handled trailing partial pool.
 */

interface ParityCase {
  name: string;
  window: number[][];
  features: number[];
  probabilities: number[];
}

const TOLERANCE = 1e-9;

/** Fixture rows are [ax, ay, az, gx, gy, gz]. */
function toSamples(window: number[][]): SensorSample[] {
  return window.map((row, i) => ({
    t: i * 20,
    ax: row[0],
    ay: row[1],
    az: row[2],
    gx: row[3],
    gy: row[4],
    gz: row[5],
  }));
}

function expectClose(actual: number[], expected: number[]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, i) => {
    expect(Math.abs(value - expected[i])).toBeLessThan(TOLERANCE);
  });
}

const suites: [string, SerialisedModel, ParityCase[]][] = [
  ['feature MLP', mlpModel as SerialisedModel, mlpCases as ParityCase[]],
  ['1D CNN (global average pooling)', cnnModel as SerialisedModel, cnnCases as ParityCase[]],
  ['1D CNN (flatten)', cnnFlattenModel as SerialisedModel, cnnFlattenCases as ParityCase[]],
];

describe.each(suites)('%s', (_name, model, cases) => {
  it('passes validation', () => {
    expect(validateModel(model, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT)).toBeNull();
  });

  it.each(cases.map((c) => [c.name, c] as const))(
    'matches the NumPy reference on a %s window',
    (_caseName, testCase) => {
      const samples = toSamples(testCase.window);
      const input =
        model.inputType === 'window'
          ? samples.map((s) => [s.ax, s.ay, s.az, s.gx, s.gy, s.gz])
          : extractFeatures(samples);

      expectClose(forward(normalise(input, model), model), testCase.probabilities);
    }
  );

  it('produces probabilities that sum to one', () => {
    for (const testCase of cases) {
      const samples = toSamples(testCase.window);
      const input =
        model.inputType === 'window'
          ? samples.map((s) => [s.ax, s.ay, s.az, s.gx, s.gy, s.gz])
          : extractFeatures(samples);
      const probabilities = forward(normalise(input, model), model);

      expect(Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(1e-12);
      probabilities.forEach((p) => expect(p).toBeGreaterThanOrEqual(0));
    }
  });
});

describe('feature extraction parity', () => {
  it('extracts the same 39 statistics as NumPy', () => {
    for (const testCase of mlpCases as ParityCase[]) {
      expectClose(extractFeatures(toSamples(testCase.window)), testCase.features);
    }
    expect(FEATURE_COUNT).toBe(39);
  });
});

describe('model validation', () => {
  const model = mlpModel as SerialisedModel;

  it('rejects an unsupported schema version', () => {
    expect(validateModel({ ...model, schemaVersion: 1 }, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT))
      .toMatch(/schema/);
  });

  it('rejects a feature count this build does not produce', () => {
    expect(validateModel({ ...model, featureCount: 40 }, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT))
      .toMatch(/40 features/);
  });

  it('rejects a CNN whose window size differs from this build', () => {
    const cnn = { ...(cnnModel as SerialisedModel), windowSize: 64 };
    expect(validateModel(cnn, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT)).toMatch(/64-sample/);
  });

  it('rejects a CNN with the wrong channel count', () => {
    const cnn = { ...(cnnModel as SerialisedModel), channels: 3 };
    expect(validateModel(cnn, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT)).toMatch(/3 channels/);
  });

  it('rejects a final layer that is not softmax', () => {
    const layers = model.layers.map((l, i) =>
      i === model.layers.length - 1 ? { ...l, activation: 'relu' } : l
    );
    expect(validateModel({ ...model, layers }, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT))
      .toMatch(/softmax/);
  });
});

describe('softmax stability', () => {
  it('does not overflow on large logits', () => {
    const huge: SerialisedModel = {
      ...(mlpModel as SerialisedModel),
      inputType: 'features',
      featureCount: 2,
      normalisation: { mean: [0, 0], std: [1, 1] },
      labels: ['NORMAL', 'FALL'],
      layers: [
        { type: 'dense', weights: [[1000, -1000], [1000, -1000]], bias: [0, 0], activation: 'softmax' },
      ],
    };
    const out = forward([1, 1], huge);
    expect(out.every((p) => Number.isFinite(p))).toBe(true);
    expect(Math.abs(out.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(1e-12);
  });
});
