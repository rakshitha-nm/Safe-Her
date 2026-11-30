/**
 * One fused accelerometer + gyroscope reading.
 *
 * Units are the Expo defaults and are load-bearing — the Python training
 * pipeline must produce features in exactly these units or on-device inference
 * silently degrades. See docs/ml.md.
 */
export interface SensorSample {
  /** Milliseconds since epoch. */
  t: number;
  /** Acceleration in g (includes gravity). */
  ax: number;
  ay: number;
  az: number;
  /** Rotation rate in radians per second. */
  gx: number;
  gy: number;
  gz: number;
}

export interface SensorAvailability {
  accelerometer: boolean;
  gyroscope: boolean;
}

/** Result of the Phase 4 background-delivery measurement. */
export interface SamplingStats {
  samples: number;
  durationMs: number;
  /** Measured rate, which may differ from the requested interval. */
  hz: number;
  gapsOver1s: number;
  longestGapMs: number;
}
