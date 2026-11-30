import type { SensorSample } from '@/types/sensor';

export type MotionClass =
  | 'NORMAL'
  | 'FALL'
  | 'SUDDEN_MOVEMENT'
  | 'STRUGGLE_LIKE'
  | 'ABNORMAL';

export interface MotionPrediction {
  label: MotionClass;
  /** Probability of `label`, 0..1. */
  score: number;
  probabilities: Record<MotionClass, number>;
  windowStart: number;
  inferenceMs: number;
}

/**
 * The seam that keeps the model replaceable.
 *
 * Swapping this TypeScript forward pass for ONNX Runtime later should touch one
 * file and no screens.
 */
export interface MotionModel {
  readonly id: string;
  readonly windowSize: number;
  load(): Promise<void>;
  readonly isLoaded: boolean;
  predict(window: SensorSample[]): Promise<MotionPrediction>;
  dispose(): void;
}

export type LayerType =
  | 'dense'
  | 'conv1d'
  | 'maxPool1d'
  | 'globalAveragePool1d'
  | 'flatten';

/** One layer. Fields are optional because they vary by type. */
export interface Layer {
  type?: LayerType;
  activation?: string;
  bias?: number[];
  /** dense: [inputs][outputs] */
  weights?: number[][];
  /** conv1d: [kernelSize][inChannels][outChannels] */
  kernel?: number[][][];
  poolSize?: number;
}

/** Serialised model, as written by ml-training/src/model_export.py (schema v2). */
export interface SerialisedModel {
  schemaVersion: number;
  id: string;
  createdAt: string;
  /** 'features' = MLP over statistics; 'window' = 1D CNN over raw samples. */
  inputType: 'features' | 'window';
  windowSize: number;
  channels: number;
  featureCount: number;
  featureNames: string[];
  labels: string[];
  /** Per feature for 'features', per channel for 'window'. */
  normalisation: { mean: number[]; std: number[] };
  layers: Layer[];
  metadata?: {
    trainedAt: string;
    trainingSessions: number;
    metrics: Record<string, unknown>;
  };
}
