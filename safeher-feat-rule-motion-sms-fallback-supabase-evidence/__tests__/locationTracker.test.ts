import { distanceBetween } from '@/features/notifications/alertMessage';
import { MAX_TRACK_POINTS, type CapturedLocation } from '@/types/emergency';
import { DEFAULT_SETTINGS, LOCATION_UPDATE_OPTIONS } from '@/types/settings';

function at(latitude: number, longitude: number): CapturedLocation {
  return { latitude, longitude, accuracy: 10, capturedAt: 0 };
}

/**
 * `appendToTrack` and `hasMovedSignificantly` live in locationTracker.ts, which
 * imports the database — so the arithmetic they depend on is tested here, and
 * the bounds they enforce are asserted against the constants they use.
 */
describe('distanceBetween', () => {
  it('is zero for the same point', () => {
    expect(distanceBetween(at(12.9716, 77.5946), at(12.9716, 77.5946))).toBe(0);
  });

  // ~111 km per degree of latitude.
  it('measures a degree of latitude correctly', () => {
    const metres = distanceBetween(at(12.0, 77.0), at(13.0, 77.0));
    expect(metres).toBeGreaterThan(110_000);
    expect(metres).toBeLessThan(112_000);
  });

  // The case the 30 m threshold exists for: consumer GPS wanders while
  // stationary, and without a floor every jitter would look like movement.
  it('reports a small jitter as a small distance', () => {
    const jitter = distanceBetween(at(12.9716, 77.5946), at(12.97162, 77.59462));
    expect(jitter).toBeLessThan(30);
  });

  it('reports a real move as a large distance', () => {
    const moved = distanceBetween(at(12.9716, 77.5946), at(12.9726, 77.5946));
    expect(moved).toBeGreaterThan(100);
  });

  it('is symmetric', () => {
    const a = at(12.9716, 77.5946);
    const b = at(12.9816, 77.6046);
    expect(distanceBetween(a, b)).toBeCloseTo(distanceBetween(b, a), 6);
  });
});

describe('track bounds', () => {
  // At one fix every 10 s this is roughly half an hour. Unbounded, a long
  // emergency would grow the document past Firestore's 1 MiB limit and stop
  // syncing entirely — losing the very record it was building.
  it('keeps the track short enough to stay inside a Firestore document', () => {
    const point = { latitude: 12.9716, longitude: 77.5946, accuracy: 10.5, capturedAt: 1757000000000 };
    const bytes = new TextEncoder().encode(
      JSON.stringify(Array.from({ length: MAX_TRACK_POINTS }, () => point))
    ).length;
    expect(bytes).toBeLessThan(1024 * 1024 * 0.1);
  });

  it('covers a useful span at a 10-second capture interval', () => {
    expect((MAX_TRACK_POINTS * 10) / 60).toBeGreaterThanOrEqual(20);
  });
});

describe('update interval options', () => {
  it('offers a way to switch follow-up messages off entirely', () => {
    expect(LOCATION_UPDATE_OPTIONS).toContain(0);
  });

  it('offers the 10-second capture interval as the fastest option', () => {
    expect(Math.min(...LOCATION_UPDATE_OPTIONS.filter((v) => v > 0))).toBe(10);
  });
});

describe('live update cadence', () => {
  // Asked for explicitly: contacts follow the person in real time during an
  // emergency, at the same rate location is captured.
  it('defaults to the capture interval', () => {
    expect(DEFAULT_SETTINGS.locationUpdateSeconds).toBe(10);
  });

  it('still allows slower intervals and Off', () => {
    expect(LOCATION_UPDATE_OPTIONS).toContain(0);
    expect(LOCATION_UPDATE_OPTIONS).toContain(60);
  });
});
