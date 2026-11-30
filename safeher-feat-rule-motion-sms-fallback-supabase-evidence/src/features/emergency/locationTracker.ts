import { saveEvent } from '@/database/sqlite';
import { syncEvent } from '@/features/emergency/emergencyService';
import { captureLocation } from '@/features/location/locationService';
import {
  distanceBetween,
  SIGNIFICANT_MOVE_M,
} from '@/features/notifications/alertMessage';
import { MAX_TRACK_POINTS, type CapturedLocation, type EmergencyEvent } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'locationTracker';

/** How often a position is captured while an emergency is running. */
export const TRACK_INTERVAL_MS = 10_000;

export { SIGNIFICANT_MOVE_M };

export interface TrackUpdate {
  event: EmergencyEvent;
  /** True when the change exceeds GPS jitter. */
  moved: boolean;
  /** Metres since the previous fix, or null when this is the first. */
  movedMetres: number | null;
}

/** Appends a fix, keeping the track bounded. */
export function appendToTrack(
  track: CapturedLocation[],
  location: CapturedLocation
): CapturedLocation[] {
  const next = [...track, location];
  return next.length > MAX_TRACK_POINTS ? next.slice(next.length - MAX_TRACK_POINTS) : next;
}

export function hasMovedSignificantly(
  previous: CapturedLocation | null,
  next: CapturedLocation
): boolean {
  if (!previous) return true;
  return distanceBetween(previous, next) >= SIGNIFICANT_MOVE_M;
}

/**
 * Captures one position and records it on the event.
 *
 * Returns null when nothing usable was obtained, so the caller can leave the
 * previous position in place rather than overwriting a good fix with a failure.
 */
export async function captureTrackPoint(
  event: EmergencyEvent
): Promise<TrackUpdate | null> {
  const result = await captureLocation();
  if (!result.ok) {
    logger.debug(SCOPE, `Track point skipped: ${result.failure}`);
    return null;
  }

  const previous = event.locationTrack[event.locationTrack.length - 1] ?? event.location;
  const movedMetres = previous ? distanceBetween(previous, result.location) : null;
  const moved = movedMetres === null || movedMetres >= SIGNIFICANT_MOVE_M;

  const updated: EmergencyEvent = {
    ...event,
    location: result.location,
    locationFailure: null,
    locationTrack: appendToTrack(event.locationTrack, result.location),
    synced: false,
  };

  await saveEvent(updated);
  void syncEvent(updated);

  return { event: updated, moved, movedMetres };
}
