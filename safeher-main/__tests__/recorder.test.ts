import { CSV_HEADER, recordingFilename, toCsv } from '@/features/sensors/recorder';
import type { SensorSample } from '@/types/sensor';

const SAMPLE: SensorSample = {
  t: 1_757_000_000_000,
  ax: 0.0123456789,
  ay: -1.5,
  az: 0.98,
  gx: 0.001,
  gy: -0.002,
  gz: 3.14159265,
};

describe('toCsv', () => {
  it('writes the header the trainer expects', () => {
    expect(toCsv([]).split('\n')[0]).toBe(CSV_HEADER);
    expect(CSV_HEADER).toBe('t,ax,ay,az,gx,gy,gz');
  });

  it('writes one row per sample with six-decimal precision', () => {
    const rows = toCsv([SAMPLE]).split('\n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toBe('1757000000000,0.012346,-1.500000,0.980000,0.001000,-0.002000,3.141593');
  });

  it('keeps sample order', () => {
    const samples = [1, 2, 3].map((t) => ({ ...SAMPLE, t }));
    const times = toCsv(samples)
      .split('\n')
      .slice(1)
      .map((row) => Number(row.split(',')[0]));
    expect(times).toEqual([1, 2, 3]);
  });
});

describe('recordingFilename', () => {
  const when = new Date('2026-09-08T10:20:30Z').getTime();

  it('uses the subject__session pattern the trainer parses', () => {
    const name = recordingFilename('s01', 'FALL', when);
    expect(name).toMatch(/^s01__FALL-[\dT-]+\.csv$/);
    // The trainer splits on the double underscore; exactly one must be present.
    expect(name.split('__')).toHaveLength(2);
  });

  it('strips characters that would break the filename pattern', () => {
    expect(recordingFilename('s 01_x/y', 'NORMAL', when).startsWith('s01xy__')).toBe(true);
  });

  it('falls back to a placeholder rather than producing an unparseable name', () => {
    expect(recordingFilename('!!!', 'NORMAL', when).startsWith('unknown__')).toBe(true);
  });
});
