import type { SensorSample } from '@/types/sensor';

/**
 * Fixed-capacity ring buffer for sensor samples.
 *
 * Sampling at 50 Hz for a long session would grow an array without bound, so
 * capacity is fixed and the oldest sample is overwritten. No allocation happens
 * per sample after construction, which matters when this runs continuously.
 */
export class SensorRingBuffer {
  private readonly items: (SensorSample | null)[];
  private writeIndex = 0;
  private filled = 0;

  constructor(public readonly capacity: number) {
    if (capacity <= 0) throw new Error('Ring buffer capacity must be positive');
    this.items = new Array<SensorSample | null>(capacity).fill(null);
  }

  push(sample: SensorSample): void {
    this.items[this.writeIndex] = sample;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.filled < this.capacity) this.filled += 1;
  }

  get size(): number {
    return this.filled;
  }

  get isFull(): boolean {
    return this.filled === this.capacity;
  }

  clear(): void {
    this.items.fill(null);
    this.writeIndex = 0;
    this.filled = 0;
  }

  /** Oldest-to-newest copy of the buffer's contents. */
  toArray(): SensorSample[] {
    const out: SensorSample[] = [];
    const start = this.filled === this.capacity ? this.writeIndex : 0;
    for (let i = 0; i < this.filled; i += 1) {
      const sample = this.items[(start + i) % this.capacity];
      if (sample) out.push(sample);
    }
    return out;
  }

  /**
   * The most recent `count` samples, oldest-to-newest, or null when there are
   * not yet enough. Returning null rather than a short window keeps callers from
   * running inference on a partially filled window.
   */
  lastWindow(count: number): SensorSample[] | null {
    if (count > this.capacity || this.filled < count) return null;
    const out: SensorSample[] = new Array<SensorSample>(count);
    for (let i = 0; i < count; i += 1) {
      const index = (this.writeIndex - count + i + this.capacity * 2) % this.capacity;
      const sample = this.items[index];
      if (!sample) return null;
      out[i] = sample;
    }
    return out;
  }
}
