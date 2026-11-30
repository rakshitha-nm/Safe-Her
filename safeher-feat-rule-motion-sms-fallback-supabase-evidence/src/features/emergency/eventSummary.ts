import type { CapturedLocation, EmergencyEvent } from '@/types/emergency';

/**
 * Presentation helpers for one emergency record.
 *
 * Pure and free of native imports so the formatting — particularly the route
 * link, which has a hard length limit — can be tested directly.
 */

/** Human-readable trigger, rather than the stored enum. */
export function describeTrigger(event: EmergencyEvent): string {
  switch (event.triggerType) {
    case 'MANUAL_SOS':
      return 'SOS button pressed';
    case 'MOTION':
      return 'Abnormal movement detected';
    case 'VOICE':
      return 'Distress keyword heard';
    case 'MULTIMODAL':
      return 'Movement and keyword together';
    default:
      return 'Unknown';
  }
}

export function describeStatus(status: EmergencyEvent['status']): string {
  switch (status) {
    case 'ACTIVE':
      return 'Still active';
    case 'NOTIFIED':
      return 'Contacts alerted';
    case 'RESOLVED':
      return 'Resolved';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status;
  }
}

/** How long the emergency lasted, or how long it has been running. */
export function formatDuration(event: EmergencyEvent, now: number): string {
  const end = event.resolvedAt ?? now;
  const seconds = Math.max(0, Math.round((end - event.createdAt) / 1000));

  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatCoordinate(location: CapturedLocation): string {
  return `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
}

/** Opens a single position in whichever maps app the phone uses. */
export function pointMapsUrl(location: CapturedLocation): string {
  return `https://maps.google.com/?q=${location.latitude.toFixed(5)},${location.longitude.toFixed(5)}`;
}

/**
 * Maximum points in a route link.
 *
 * Google Maps' directions URL accepts a limited number of waypoints and long
 * URLs are rejected outright, so a 180-point track is thinned rather than sent
 * whole — an unopenable link would be worse than an approximate one.
 */
export const MAX_ROUTE_POINTS = 10;

/** Evenly spaced sample of a track, always keeping the first and last points. */
export function thinTrack(
  track: CapturedLocation[],
  max = MAX_ROUTE_POINTS
): CapturedLocation[] {
  if (track.length <= max) return track;

  const step = (track.length - 1) / (max - 1);
  const out: CapturedLocation[] = [];
  for (let i = 0; i < max; i += 1) out.push(track[Math.round(i * step)]);
  return out;
}

/**
 * A link that draws the whole path the person took.
 *
 * Returns null below two points: Google Maps' directions form needs an origin
 * and a destination, and a "route" of one point would open a meaningless empty
 * navigation rather than showing the place.
 */
export function routeMapsUrl(track: CapturedLocation[]): string | null {
  if (track.length < 2) return null;
  const points = thinTrack(track)
    .map((p) => `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`)
    .join('/');
  return `https://www.google.com/maps/dir/${points}`;
}

export interface TrackStats {
  points: number;
  firstAt: number | null;
  lastAt: number | null;
  /** Straight-line metres between the first and last fix. */
  displacementM: number | null;
  bestAccuracyM: number | null;
}

export function summariseTrack(
  track: CapturedLocation[],
  distance: (a: CapturedLocation, b: CapturedLocation) => number
): TrackStats {
  if (track.length === 0) {
    return { points: 0, firstAt: null, lastAt: null, displacementM: null, bestAccuracyM: null };
  }

  const first = track[0];
  const last = track[track.length - 1];
  const accuracies = track
    .map((p) => p.accuracy)
    .filter((a): a is number => a !== null && Number.isFinite(a));

  return {
    points: track.length,
    firstAt: first.capturedAt,
    lastAt: last.capturedAt,
    displacementM: track.length > 1 ? distance(first, last) : null,
    bestAccuracyM: accuracies.length > 0 ? Math.min(...accuracies) : null,
  };
}
