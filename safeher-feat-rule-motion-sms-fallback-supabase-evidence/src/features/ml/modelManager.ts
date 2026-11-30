import { DEFAULT_SMOOTHING, RULE_SMOOTHING, type SmoothingConfig } from '@/features/ml/smoothingConfig';
import { motionModel } from '@/ml/motion/motionModel';
import { ruleMotionModel } from '@/ml/motion/ruleDetector';
import type { MotionModel, MotionPrediction } from '@/ml/motion/types';
import type { SensorSample } from '@/types/sensor';
import { logger } from '@/utils/logger';

const SCOPE = 'modelManager';

export interface ModelInfo {
  version: string;
  loaded: boolean;
  inputType: 'features' | 'window' | 'rules' | null;
  labels: string[];
  trainedAt: string | null;
  trainingSessions: number;
  /** Null when loaded; otherwise why it is not. */
  unavailableReason: string | null;
}

/**
 * The single place the app talks to a model.
 *
 * Model loading is deliberately kept out of screens and out of the monitoring
 * loop: swapping the bundled model, or replacing the whole TypeScript forward
 * pass with ONNX Runtime later, should touch this file and nothing else.
 *
 * When no trained model is bundled it falls back to the rule-based detector in
 * ml/motion/ruleDetector.ts, so motion detection works without training data.
 * A bundled model, once one passes validation, always takes precedence.
 *
 * It also owns the version string that is written onto every emergency event, so
 * a prediction can always be traced back to the model that produced it.
 */
class ModelManager {
  private loadPromise: Promise<void> | null = null;
  private inferenceCount = 0;
  private totalInferenceMs = 0;

  /** Idempotent and safe to call concurrently. */
  async loadModel(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = motionModel.load().catch((error) => {
        logger.error(SCOPE, 'Model load threw', error);
        this.loadPromise = null;
      });
    }
    await this.loadPromise;
  }

  /** The trained model when one loaded, otherwise the rules. */
  private get active(): MotionModel {
    return motionModel.isLoaded ? motionModel : ruleMotionModel;
  }

  /** True while detection runs on rules rather than a trained model. */
  get usesRules(): boolean {
    return !motionModel.isLoaded;
  }

  get isLoaded(): boolean {
    return this.active.isLoaded;
  }

  getModelVersion(): string {
    return this.active.id;
  }

  /** Rules and the trained model fire at different rates, so smooth them differently. */
  get smoothing(): SmoothingConfig {
    return this.usesRules ? RULE_SMOOTHING : DEFAULT_SMOOTHING;
  }

  getModelInfo(): ModelInfo {
    if (this.usesRules) {
      return {
        version: ruleMotionModel.id,
        loaded: true,
        inputType: 'rules',
        labels: [...ruleMotionModel.labels],
        trainedAt: null,
        trainingSessions: 0,
        unavailableReason: null,
      };
    }
    const model = motionModel.serialised;
    return {
      version: motionModel.id,
      loaded: motionModel.isLoaded,
      inputType: model?.inputType ?? null,
      labels: model?.labels ?? [],
      trainedAt: model?.metadata?.trainedAt ?? null,
      trainingSessions: model?.metadata?.trainingSessions ?? 0,
      unavailableReason: motionModel.unavailableReason,
    };
  }

  /** Mean inference time, for the debug screen's performance panel. */
  get averageInferenceMs(): number {
    return this.inferenceCount === 0 ? 0 : this.totalInferenceMs / this.inferenceCount;
  }

  /**
   * Returns null rather than throwing on failure: monitoring must keep running
   * on the other modalities regardless.
   */
  async predict(window: SensorSample[]): Promise<MotionPrediction | null> {
    try {
      const prediction = await this.active.predict(window);
      this.inferenceCount += 1;
      this.totalInferenceMs += prediction.inferenceMs;
      return prediction;
    } catch (error) {
      logger.warn(SCOPE, 'Inference failed', error);
      return null;
    }
  }

  /** Forces a reload — used after a model is replaced in a new build. */
  async updateModel(): Promise<void> {
    motionModel.dispose();
    this.loadPromise = null;
    this.inferenceCount = 0;
    this.totalInferenceMs = 0;
    await this.loadModel();
  }

  /** Null whenever detection can run — the rules are always available. */
  validateModel(): string | null {
    return this.usesRules ? null : motionModel.unavailableReason;
  }
}

export const modelManager = new ModelManager();
