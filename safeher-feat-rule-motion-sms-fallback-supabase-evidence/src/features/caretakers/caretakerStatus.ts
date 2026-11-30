import { isEventLive } from '@/features/emergency/restorePolicy';
import type { EmergencyEvent } from '@/types/emergency';

/**
 * What a caretaker's dashboard says about one person.
 *
 * Pure so the "is she in an emergency right now" decision can be tested.
 */

export interface CaretakerSummary {
  /** The emergency happening now, if any. */
  active: EmergencyEvent | null;
  /** The newest event of any kind. */
  latest: EmergencyEvent | null;
  /** How many of the loaded events were real emergencies, not cancelled. */
  emergencyCount: number;
}

function isOpen(event: EmergencyEvent): boolean {
  return event.status === 'ACTIVE' || event.status === 'NOTIFIED';
}

/**
 * An open event counts as happening now only while it is recent or still
 * moving. Her phone closes an emergency abandoned by a crash on its next launch,
 * but until then the record says "active" forever — and a dashboard that shows
 * a stale red alarm for days teaches the family to ignore it. A track point
 * within the recovery window means her phone is still reporting, so a long
 * emergency stays live.
 */
export function isLiveForCaretaker(event: EmergencyEvent, now: number): boolean {
  if (!isOpen(event)) return false;
  const lastSign = Math.max(
    event.createdAt,
    event.location?.capturedAt ?? 0,
    event.locationTrack[event.locationTrack.length - 1]?.capturedAt ?? 0
  );
  return isEventLive(lastSign, now);
}

export function summariseForCaretaker(events: EmergencyEvent[], now: number): CaretakerSummary {
  const sorted = [...events].sort((a, b) => b.createdAt - a.createdAt);
  return {
    active: sorted.find((event) => isLiveForCaretaker(event, now)) ?? null,
    latest: sorted[0] ?? null,
    emergencyCount: sorted.filter((event) => event.status !== 'CANCELLED').length,
  };
}

/** The newest position known for an event. */
export function lastKnownPosition(event: EmergencyEvent) {
  return event.locationTrack[event.locationTrack.length - 1] ?? event.location;
}
