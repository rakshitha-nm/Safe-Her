import {
  describeStatus,
  describeTrigger,
  formatCoordinate,
  formatDuration,
  MAX_ROUTE_POINTS,
  pointMapsUrl,
  routeMapsUrl,
  summariseTrack,
  thinTrack,
} from '@/features/emergency/eventSummary';
import { distanceBetween } from '@/features/notifications/alertMessage';
import { EMPTY_SCORES, type CapturedLocation, type EmergencyEvent } from '@/types/emergency';

function at(latitude: number, longitude: number, capturedAt = 0, accuracy: number | null = 10): CapturedLocation {
  return { latitude, longitude, accuracy, capturedAt };
}

const EVENT: EmergencyEvent = {
  id: 'e1', userId: 'u1', createdAt: 1_000_000, status: 'RESOLVED', triggerType: 'VOICE',
  triggerReasons: [], location: at(12.9716, 77.5946), locationFailure: null, scores: EMPTY_SCORES,
  detectedKeyword: null, detectedLanguage: null, predictedAction: null, predictedConfidence: null,
  modelVersion: null, notifiedContactIds: [], evidencePaths: [], locationTrack: [],
  resolvedAt: null, synced: true,
};

describe('describeTrigger', () => {
  // The stored enum means nothing to the person reading their own history.
  it('names every trigger in plain words', () => {
    expect(describeTrigger({ ...EVENT, triggerType: 'MANUAL_SOS' })).toContain('SOS button');
    expect(describeTrigger({ ...EVENT, triggerType: 'MOTION' })).toContain('movement');
    expect(describeTrigger({ ...EVENT, triggerType: 'VOICE' })).toContain('keyword');
    expect(describeTrigger({ ...EVENT, triggerType: 'MULTIMODAL' })).toContain('together');
  });
});

describe('describeStatus', () => {
  it('distinguishes an emergency still running from a closed one', () => {
    expect(describeStatus('ACTIVE')).toContain('Still active');
    expect(describeStatus('RESOLVED')).toBe('Resolved');
    expect(describeStatus('CANCELLED')).toBe('Cancelled');
  });
});

describe('formatDuration', () => {
  it('counts up to now while an emergency is still running', () => {
    expect(formatDuration({ ...EVENT, resolvedAt: null }, 1_000_000 + 45_000)).toBe('45s');
  });

  it('uses the resolution time once closed, not the clock', () => {
    const closed = { ...EVENT, resolvedAt: 1_000_000 + 90_000 };
    expect(formatDuration(closed, 9_999_999_999)).toBe('1m 30s');
  });

  it('reads sensibly across minutes and hours', () => {
    expect(formatDuration({ ...EVENT, resolvedAt: 1_000_000 + 3_600_000 }, 0)).toBe('1h 0m');
    expect(formatDuration({ ...EVENT, resolvedAt: 1_000_000 + 5_400_000 }, 0)).toBe('1h 30m');
  });

  it('never shows a negative duration', () => {
    expect(formatDuration(EVENT, 0)).toBe('0s');
  });
});

describe('maps links', () => {
  it('opens a single point', () => {
    expect(pointMapsUrl(at(12.9716, 77.5946))).toBe('https://maps.google.com/?q=12.97160,77.59460');
  });

  // A route of one point would open an empty navigation rather than a place.
  it('needs at least two points to draw a route', () => {
    expect(routeMapsUrl([])).toBeNull();
    expect(routeMapsUrl([at(12.97, 77.59)])).toBeNull();
    expect(routeMapsUrl([at(12.97, 77.59), at(12.98, 77.60)])).toContain('/maps/dir/');
  });

  // Google Maps rejects very long URLs, so a 180-point track is thinned. An
  // unopenable link would be worse than an approximate one.
  it('keeps a long track route link openable', () => {
    const track = Array.from({ length: 180 }, (_, i) => at(12.97 + i * 0.0001, 77.59, i));
    const url = routeMapsUrl(track)!;
    expect(url.split('/').filter((s) => s.includes(',')).length).toBeLessThanOrEqual(MAX_ROUTE_POINTS);
    expect(url.length).toBeLessThan(500);
  });
});

describe('thinTrack', () => {
  it('leaves a short track alone', () => {
    const track = [at(1, 1), at(2, 2), at(3, 3)];
    expect(thinTrack(track)).toEqual(track);
  });

  // The start and end are the two points that matter most in an emergency.
  it('always keeps the first and last point', () => {
    const track = Array.from({ length: 100 }, (_, i) => at(i, i));
    const thinned = thinTrack(track, 5);
    expect(thinned).toHaveLength(5);
    expect(thinned[0]).toEqual(track[0]);
    expect(thinned[thinned.length - 1]).toEqual(track[track.length - 1]);
  });
});

describe('summariseTrack', () => {
  it('reports nothing for an empty track', () => {
    const stats = summariseTrack([], distanceBetween);
    expect(stats).toEqual({ points: 0, firstAt: null, lastAt: null, displacementM: null, bestAccuracyM: null });
  });

  it('measures displacement between the first and last fix', () => {
    const stats = summariseTrack([at(12.97, 77.59, 1000), at(12.98, 77.59, 2000)], distanceBetween);
    expect(stats.points).toBe(2);
    expect(stats.firstAt).toBe(1000);
    expect(stats.lastAt).toBe(2000);
    expect(stats.displacementM).toBeGreaterThan(1000);
  });

  it('reports the best accuracy achieved, ignoring missing values', () => {
    const stats = summariseTrack(
      [at(12.97, 77.59, 0, 40), at(12.97, 77.59, 0, null), at(12.97, 77.59, 0, 8)],
      distanceBetween
    );
    expect(stats.bestAccuracyM).toBe(8);
  });

  it('gives no displacement for a single fix', () => {
    expect(summariseTrack([at(12.97, 77.59)], distanceBetween).displacementM).toBeNull();
  });
});

describe('formatCoordinate', () => {
  it('shows metre-level precision', () => {
    expect(formatCoordinate(at(12.97160123, 77.59460987))).toBe('12.97160, 77.59461');
  });
});
