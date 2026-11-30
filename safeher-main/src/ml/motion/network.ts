import type { Layer, SerialisedModel } from '@/ml/motion/types';

/**
 * Forward pass, mirroring `ml-training/src/reference_inference.py`.
 *
 * Small enough to be audited by eye, which is the point: a windowed activity
 * classifier is a few hundred thousand multiply-accumulates at 2 Hz, so there is
 * no reason to carry a native inference runtime for it.
 *
 * A tensor here is either a vector (`number[]`) or a 2-D (timesteps × channels)
 * array. Conv and pooling layers consume the 2-D form; dense layers consume the
 * vector. `flatten` and `globalAveragePool1d` are what convert between them.
 */

export type Tensor1D = number[];
export type Tensor2D = number[][];

function relu1d(values: Tensor1D): Tensor1D {
  return values.map((v) => (v > 0 ? v : 0));
}

/**
 * Softmax with the max subtracted before exponentiating. Without that shift a
 * large logit overflows to Infinity and every probability becomes NaN.
 */
function softmax(values: Tensor1D): Tensor1D {
  let max = -Infinity;
  for (const v of values) if (v > max) max = v;

  const exps = values.map((v) => Math.exp(v - max));
  let total = 0;
  for (const e of exps) total += e;
  return exps.map((e) => e / total);
}

function activate1d(values: Tensor1D, activation: string): Tensor1D {
  if (activation === 'relu') return relu1d(values);
  if (activation === 'softmax') return softmax(values);
  return values;
}

function activate2d(values: Tensor2D, activation: string): Tensor2D {
  if (activation === 'relu') return values.map(relu1d);
  return values;
}

function denseForward(input: Tensor1D, weights: number[][], bias: number[]): Tensor1D {
  const out = new Array<number>(bias.length);
  for (let j = 0; j < out.length; j += 1) {
    let sum = bias[j];
    for (let i = 0; i < input.length; i += 1) sum += input[i] * weights[i][j];
    out[j] = sum;
  }
  return out;
}

/** Valid padding, stride 1. `kernel` is [kernelSize][inChannels][outChannels]. */
function conv1dForward(input: Tensor2D, kernel: number[][][], bias: number[]): Tensor2D {
  const kernelSize = kernel.length;
  const inChannels = kernel[0].length;
  const outChannels = bias.length;
  const steps = input.length - kernelSize + 1;

  const out: Tensor2D = new Array(steps);
  for (let t = 0; t < steps; t += 1) {
    const row = new Array<number>(outChannels);
    for (let o = 0; o < outChannels; o += 1) {
      let sum = bias[o];
      for (let k = 0; k < kernelSize; k += 1) {
        const inputRow = input[t + k];
        const kernelRow = kernel[k];
        for (let c = 0; c < inChannels; c += 1) sum += inputRow[c] * kernelRow[c][o];
      }
      row[o] = sum;
    }
    out[t] = row;
  }
  return out;
}

/** Drops a trailing partial window, matching NumPy's reshape-based pooling. */
function maxPool1d(input: Tensor2D, poolSize: number): Tensor2D {
  const steps = Math.floor(input.length / poolSize);
  const channels = input[0]?.length ?? 0;
  const out: Tensor2D = new Array(steps);

  for (let t = 0; t < steps; t += 1) {
    const row = new Array<number>(channels).fill(-Infinity);
    for (let p = 0; p < poolSize; p += 1) {
      const source = input[t * poolSize + p];
      for (let c = 0; c < channels; c += 1) if (source[c] > row[c]) row[c] = source[c];
    }
    out[t] = row;
  }
  return out;
}

function globalAveragePool1d(input: Tensor2D): Tensor1D {
  const channels = input[0]?.length ?? 0;
  const out = new Array<number>(channels).fill(0);
  for (const row of input) for (let c = 0; c < channels; c += 1) out[c] += row[c];
  return out.map((sum) => sum / input.length);
}

function flatten(input: Tensor2D): Tensor1D {
  const out: Tensor1D = [];
  for (const row of input) out.push(...row);
  return out;
}

/** Per-feature for an MLP; broadcast per channel for a CNN window. */
export function normalise(
  input: Tensor1D | Tensor2D,
  model: SerialisedModel
): Tensor1D | Tensor2D {
  const { mean, std } = model.normalisation;
  if (model.inputType === 'window') {
    return (input as Tensor2D).map((row) => row.map((v, c) => (v - mean[c]) / std[c]));
  }
  return (input as Tensor1D).map((v, i) => (v - mean[i]) / std[i]);
}

export function forward(input: Tensor1D | Tensor2D, model: SerialisedModel): Tensor1D {
  let vector: Tensor1D | null = model.inputType === 'window' ? null : (input as Tensor1D);
  let matrix: Tensor2D | null = model.inputType === 'window' ? (input as Tensor2D) : null;

  for (const layer of model.layers as Layer[]) {
    const kind = layer.type ?? 'dense';

    if (kind === 'dense') {
      if (!vector) throw new Error('dense layer received a 2-D tensor; add a flatten first');
      vector = activate1d(denseForward(vector, layer.weights!, layer.bias!), layer.activation!);
    } else if (kind === 'conv1d') {
      if (!matrix) throw new Error('conv1d layer received a 1-D tensor');
      matrix = activate2d(conv1dForward(matrix, layer.kernel!, layer.bias!), layer.activation!);
    } else if (kind === 'maxPool1d') {
      if (!matrix) throw new Error('maxPool1d layer received a 1-D tensor');
      matrix = maxPool1d(matrix, layer.poolSize!);
    } else if (kind === 'globalAveragePool1d') {
      if (!matrix) throw new Error('globalAveragePool1d received a 1-D tensor');
      vector = globalAveragePool1d(matrix);
      matrix = null;
    } else if (kind === 'flatten') {
      if (!matrix) throw new Error('flatten received a 1-D tensor');
      vector = flatten(matrix);
      matrix = null;
    } else {
      throw new Error(`Unknown layer type: ${String(kind)}`);
    }
  }

  if (!vector) throw new Error('Model did not reduce to a vector; it needs a flatten or pooling layer');
  return vector;
}

/** Validates a model file before it is trusted, so a bad export fails loudly. */
export function validateModel(
  model: SerialisedModel,
  expectedFeatures: number,
  expectedWindow: number,
  expectedChannels: number
): string | null {
  if (model.schemaVersion !== 2) return `Unsupported model schema v${model.schemaVersion}.`;
  if (model.layers.length === 0) return 'Model has no layers.';

  const normLength = model.normalisation.mean.length;
  if (model.inputType === 'features') {
    if (model.featureCount !== expectedFeatures) {
      return `Model expects ${model.featureCount} features but this build produces ${expectedFeatures}.`;
    }
    if (normLength !== expectedFeatures) return 'Normalisation length does not match the feature count.';
  } else if (model.inputType === 'window') {
    if (model.windowSize !== expectedWindow) {
      return `Model expects a ${model.windowSize}-sample window but this build uses ${expectedWindow}.`;
    }
    if (model.channels !== expectedChannels || normLength !== expectedChannels) {
      return `Model expects ${model.channels} channels but this build provides ${expectedChannels}.`;
    }
  } else {
    return `Unknown inputType: ${String(model.inputType)}`;
  }

  const last = model.layers[model.layers.length - 1] as Layer;
  if ((last.type ?? 'dense') !== 'dense' || last.activation !== 'softmax') {
    return 'Final layer must be dense with softmax so outputs are probabilities.';
  }
  if ((last.bias?.length ?? 0) !== model.labels.length) {
    return `Final layer emits ${last.bias?.length ?? 0} values but the model declares ${model.labels.length} labels.`;
  }
  return null;
}
