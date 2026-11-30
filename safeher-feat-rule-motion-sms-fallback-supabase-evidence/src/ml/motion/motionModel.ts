import { bundledModel } from '@/ml/motion/bundledModel';
import { forward, normalise, validateModel } from '@/ml/motion/network';
import type { MotionClass, MotionModel, MotionPrediction, SerialisedModel } from '@/ml/motion/types';
import { CHANNEL_COUNT, extractFeatures, FEATURE_COUNT } from '@/ml/preprocessing/features';
import type { SensorSample } from '@/types/sensor';
import { WINDOW_SIZE } from '@/utils/constants';
import { logger } from '@/utils/logger';

const SCOPE = 'motionModel';

export class ModelUnavailableError extends Error {}

/**
 * Motion classifier backed by the bundled dense network.
 *
 * When no model is bundled — the state this repository ships in — `load()`
 * fails with a clear reason and the app reports motion detection as unavailable
 * instead of emitting scores from nothing.
 */
class DenseMotionModel implements MotionModel {
  readonly windowSize = WINDOW_SIZE;
  private model: SerialisedModel | null = null;
  private loadError: string | null = null;

  get id(): string {
    return this.model?.id ?? 'none';
  }

  get isLoaded(): boolean {
    return this.model !== null;
  }

  /** The loaded model file, for version and metadata reporting. */
  get serialised(): SerialisedModel | null {
    return this.model;
  }

  /** The reason the model is unusable, or null when it loaded. */
  get unavailableReason(): string | null {
    return this.model ? null : (this.loadError ?? 'No motion model is bundled with this build.');
  }

  async load(): Promise<void> {
    if (this.model) return;

    if (!bundledModel) {
      this.loadError =
        'No motion model is bundled with this build. Train one with ml-training/src/train.py, then point src/ml/motion/bundledModel.ts at it.';
      logger.warn(SCOPE, this.loadError);
      return;
    }

    const problem = validateModel(bundledModel, FEATURE_COUNT, WINDOW_SIZE, CHANNEL_COUNT);
    if (problem) {
      this.loadError = problem;
      logger.error(SCOPE, `Bundled model rejected: ${problem}`);
      return;
    }

    this.model = bundledModel;
    this.loadError = null;
    logger.info(SCOPE, `Loaded motion model ${this.model.id}`);
  }

  async predict(window: SensorSample[]): Promise<MotionPrediction> {
    const model = this.model;
    if (!model) throw new ModelUnavailableError(this.unavailableReason ?? 'Model not loaded.');
    if (window.length !== this.windowSize) {
      throw new Error(`Expected a window of ${this.windowSize} samples, got ${window.length}.`);
    }

    const startedAt = Date.now();

    // A feature model consumes the 39 statistics; a CNN consumes the raw window
    // in the same channel order the trainer used.
    const input =
      model.inputType === 'window'
        ? window.map((s) => [s.ax, s.ay, s.az, s.gx, s.gy, s.gz])
        : extractFeatures(window);

    const probabilities = forward(normalise(input, model), model);

    let bestIndex = 0;
    for (let i = 1; i < probabilities.length; i += 1) {
      if (probabilities[i] > probabilities[bestIndex]) bestIndex = i;
    }

    const byLabel = {} as Record<MotionClass, number>;
    model.labels.forEach((label, i) => {
      byLabel[label as MotionClass] = probabilities[i];
    });

    return {
      label: model.labels[bestIndex] as MotionClass,
      score: probabilities[bestIndex],
      probabilities: byLabel,
      windowStart: window[0].t,
      inferenceMs: Date.now() - startedAt,
    };
  }

  dispose(): void {
    this.model = null;
  }
}

export const motionModel = new DenseMotionModel();
