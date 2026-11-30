import { SensorRingBuffer } from '@/features/sensors/ringBuffer';
import type { SensorSample } from '@/types/sensor';

function sample(t: number): SensorSample {
  return { t, ax: t, ay: 0, az: 0, gx: 0, gy: 0, gz: 0 };
}

describe('SensorRingBuffer', () => {
  it('rejects a non-positive capacity', () => {
    expect(() => new SensorRingBuffer(0)).toThrow();
    expect(() => new SensorRingBuffer(-1)).toThrow();
  });

  it('fills in order before wrapping', () => {
    const buffer = new SensorRingBuffer(4);
    [1, 2, 3].forEach((t) => buffer.push(sample(t)));
    expect(buffer.size).toBe(3);
    expect(buffer.isFull).toBe(false);
    expect(buffer.toArray().map((s) => s.t)).toEqual([1, 2, 3]);
  });

  it('overwrites the oldest sample once full', () => {
    const buffer = new SensorRingBuffer(4);
    [1, 2, 3, 4, 5, 6].forEach((t) => buffer.push(sample(t)));
    expect(buffer.size).toBe(4);
    expect(buffer.isFull).toBe(true);
    expect(buffer.toArray().map((s) => s.t)).toEqual([3, 4, 5, 6]);
  });

  it('does not grow beyond capacity under sustained load', () => {
    const buffer = new SensorRingBuffer(50);
    for (let t = 0; t < 10_000; t += 1) buffer.push(sample(t));
    expect(buffer.size).toBe(50);
    expect(buffer.toArray()).toHaveLength(50);
    expect(buffer.toArray()[0].t).toBe(9950);
  });

  describe('lastWindow', () => {
    it('returns null until enough samples exist', () => {
      const buffer = new SensorRingBuffer(10);
      [1, 2].forEach((t) => buffer.push(sample(t)));
      expect(buffer.lastWindow(4)).toBeNull();
    });

    it('never returns a partially filled window', () => {
      const buffer = new SensorRingBuffer(10);
      for (let t = 1; t <= 3; t += 1) buffer.push(sample(t));
      expect(buffer.lastWindow(4)).toBeNull();
      buffer.push(sample(4));
      expect(buffer.lastWindow(4)?.map((s) => s.t)).toEqual([1, 2, 3, 4]);
    });

    it('returns the newest samples oldest-first, across a wrap', () => {
      const buffer = new SensorRingBuffer(5);
      for (let t = 1; t <= 8; t += 1) buffer.push(sample(t));
      expect(buffer.lastWindow(3)?.map((s) => s.t)).toEqual([6, 7, 8]);
      expect(buffer.lastWindow(5)?.map((s) => s.t)).toEqual([4, 5, 6, 7, 8]);
    });

    it('refuses a window larger than capacity', () => {
      const buffer = new SensorRingBuffer(4);
      for (let t = 1; t <= 10; t += 1) buffer.push(sample(t));
      expect(buffer.lastWindow(5)).toBeNull();
    });
  });

  it('clear resets size and contents', () => {
    const buffer = new SensorRingBuffer(4);
    [1, 2, 3, 4, 5].forEach((t) => buffer.push(sample(t)));
    buffer.clear();
    expect(buffer.size).toBe(0);
    expect(buffer.isFull).toBe(false);
    expect(buffer.toArray()).toEqual([]);
    expect(buffer.lastWindow(1)).toBeNull();

    buffer.push(sample(99));
    expect(buffer.toArray().map((s) => s.t)).toEqual([99]);
  });
});
