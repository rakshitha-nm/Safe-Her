import { Accelerometer, Gyroscope } from 'expo-sensors';
import type { Subscription } from 'expo-sensors/build/DeviceSensor';

import { SensorRingBuffer } from '@/features/sensors/ringBuffer';
import type { SamplingStats, SensorAvailability, SensorSample } from '@/types/sensor';
import {
  BUFFER_CAPACITY,
  SAMPLE_GAP_THRESHOLD_MS,
  SAMPLE_INTERVAL_MS,
} from '@/utils/constants';
import { logger } from '@/utils/logger';

const SCOPE = 'sensorService';

/**
 * Fuses the accelerometer and gyroscope into a single sample stream.
 *
 * Expo delivers the two sensors as independent subscriptions with their own
 * timing. Rather than interpolate, we emit one fused sample per accelerometer
 * reading, pairing it with the most recent gyroscope reading. The accelerometer
 * is the primary signal for activity recognition, so its cadence sets the rate.
 *
 * Sampling only runs while the app is foregrounded. Android does not deliver
 * sensor events to a backgrounded app, and no Expo API changes that — see
 * docs/technical-limitations.md.
 */
class SensorMonitor {
  readonly buffer = new SensorRingBuffer(BUFFER_CAPACITY);

  private accelSub: Subscription | null = null;
  private gyroSub: Subscription | null = null;
  private latestGyro = { x: 0, y: 0, z: 0 };
  private listeners = new Set<(sample: SensorSample) => void>();

  private startedAt = 0;
  private sampleCount = 0;
  private lastSampleAt = 0;
  private gapsOverThreshold = 0;
  private longestGapMs = 0;

  get isRunning(): boolean {
    return this.accelSub !== null;
  }

  async checkAvailability(): Promise<SensorAvailability> {
    const [accelerometer, gyroscope] = await Promise.all([
      Accelerometer.isAvailableAsync().catch(() => false),
      Gyroscope.isAvailableAsync().catch(() => false),
    ]);
    return { accelerometer, gyroscope };
  }

  /** Idempotent: calling start twice does not double-subscribe. */
  async start(): Promise<boolean> {
    if (this.isRunning) return true;

    const availability = await this.checkAvailability();
    if (!availability.accelerometer) {
      logger.warn(SCOPE, 'No accelerometer on this device; motion sensing unavailable');
      return false;
    }

    this.resetStats();
    Accelerometer.setUpdateInterval(SAMPLE_INTERVAL_MS);

    if (availability.gyroscope) {
      Gyroscope.setUpdateInterval(SAMPLE_INTERVAL_MS);
      this.gyroSub = Gyroscope.addListener(({ x, y, z }) => {
        this.latestGyro = { x, y, z };
      });
    } else {
      // A missing gyroscope is survivable: the model receives zeroed rotation
      // and the motion score is degraded but still produced.
      logger.warn(SCOPE, 'No gyroscope; rotation channels will be zero');
    }

    this.accelSub = Accelerometer.addListener(({ x, y, z }) => this.onAccelerometer(x, y, z));
    this.startedAt = Date.now();
    logger.info(SCOPE, `Sampling started at ${SAMPLE_INTERVAL_MS} ms interval`);
    return true;
  }

  stop(): void {
    this.accelSub?.remove();
    this.gyroSub?.remove();
    this.accelSub = null;
    this.gyroSub = null;
    logger.info(SCOPE, `Sampling stopped after ${this.sampleCount} samples`);
  }

  subscribe(listener: (sample: SensorSample) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private onAccelerometer(x: number, y: number, z: number): void {
    const now = Date.now();

    if (this.lastSampleAt > 0) {
      const gap = now - this.lastSampleAt;
      if (gap > SAMPLE_GAP_THRESHOLD_MS) this.gapsOverThreshold += 1;
      if (gap > this.longestGapMs) this.longestGapMs = gap;
    }
    this.lastSampleAt = now;
    this.sampleCount += 1;

    const sample: SensorSample = {
      t: now,
      ax: x,
      ay: y,
      az: z,
      gx: this.latestGyro.x,
      gy: this.latestGyro.y,
      gz: this.latestGyro.z,
    };

    this.buffer.push(sample);
    this.listeners.forEach((listener) => listener(sample));
  }

  private resetStats(): void {
    this.buffer.clear();
    this.sampleCount = 0;
    this.lastSampleAt = 0;
    this.gapsOverThreshold = 0;
    this.longestGapMs = 0;
    this.startedAt = 0;
  }

  /**
   * Measured delivery statistics. This is the instrument for the Phase 4
   * background spike: a gap longer than the threshold means Android stopped
   * delivering while the app was not in front.
   */
  getStats(): SamplingStats {
    const durationMs = this.startedAt > 0 ? Date.now() - this.startedAt : 0;
    return {
      samples: this.sampleCount,
      durationMs,
      hz: durationMs > 0 ? (this.sampleCount / durationMs) * 1000 : 0,
      gapsOver1s: this.gapsOverThreshold,
      longestGapMs: this.longestGapMs,
    };
  }
}

export const sensorMonitor = new SensorMonitor();
