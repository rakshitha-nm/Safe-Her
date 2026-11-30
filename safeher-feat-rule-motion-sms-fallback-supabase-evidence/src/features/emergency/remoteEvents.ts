import { isEventLive } from '@/features/emergency/restorePolicy';
import type {
  CapturedLocation,
  EmergencyEvent,
  EmergencyStatus,
  LocationFailure,
  TriggerType,
} from '@/types/emergency';

/**
 * Bringing emergency history back from Firestore.
 *
 * Events have always been pushed to Firestore, but History only ever read the
 * phone's own database. Reinstalling the app — or installing a build that forced
 * an uninstall — wiped that database, and every past emergency vanished from
 * the app while still sitting safely in the account. These rules decide what a
 * Firestore document turns back into, and which ones are worth putting on the
 * device.
 *
 * Pure and free of Firebase and SQLite imports so they can be tested directly.
 */

const STATUSES: readonly EmergencyStatus[] = ['ACTIVE', 'NOTIFIED', 'RESOLVED', 'CANCELLED'];
const TRIGGERS: readonly TriggerType[] = ['MANUAL_SOS', 'MOTION', 'VOICE', 'MULTIMODAL'];
const FAILURES: readonly LocationFailure[] = [
  'PERMISSION_DENIED',
  'TIMEOUT',
  'UNAVAILABLE',
  'DISABLED',
];

/** How many past events to pull. Matches what History lists from the device. */
export const REMOTE_HISTORY_LIMIT = 50;

type RemoteData = Record<string, unknown>;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function track(value: unknown): CapturedLocation[] {
  if (!Array.isArray(value)) return [];
  const points: CapturedLocation[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const point = raw as RemoteData;
    const latitude = num(point.latitude);
    const longitude = num(point.longitude);
    const capturedAt = num(point.capturedAt);
    // A point without both coordinates and a time cannot be drawn or ordered.
    if (latitude === null || longitude === null || capturedAt === null) continue;
    points.push({ latitude, longitude, accuracy: num(point.accuracy), capturedAt });
  }
  return points;
}

/**
 * Turns a Firestore document back into an event.
 *
 * Firestore data is untyped, and a document written by an older build may lack
 * fields added since. Anything malformed falls back to "not recorded" rather
 * than failing the whole restore; only a document missing what makes it an
 * emergency at all — when, what state, how it began — is rejected.
 */
export function fromFirestoreEvent(
  id: string,
  data: RemoteData,
  userId: string
): EmergencyEvent | null {
  const createdAt = num(data.createdAt);
  const status = oneOf(data.status, STATUSES);
  const triggerType = oneOf(data.triggerType, TRIGGERS);
  if (createdAt === null || status === null || triggerType === null) return null;

  // The path already scopes this to the user, but a document claiming another
  // owner is not one to copy onto this phone.
  if (data.userId !== undefined && data.userId !== userId) return null;

  const locationTrack = track(data.locationTrack);
  const latitude = num(data.latitude);
  const longitude = num(data.longitude);
  const lastPoint = locationTrack[locationTrack.length - 1];

  return {
    id,
    userId,
    createdAt,
    status,
    triggerType,
    triggerReasons: strings(data.triggerReasons),
    location:
      latitude !== null && longitude !== null
        ? {
            latitude,
            longitude,
            accuracy: num(data.locationAccuracy),
            // Builds before this change did not upload when the fix was taken.
            // The newest track point is the same fix when tracking ran; the
            // event's start time is the honest fallback when it did not.
            capturedAt: num(data.locationCapturedAt) ?? lastPoint?.capturedAt ?? createdAt,
          }
        : null,
    locationFailure: oneOf(data.locationFailure, FAILURES),
    scores: {
      motion: num(data.motionScore),
      voice: num(data.voiceScore),
      threat: num(data.threatScore),
    },
    detectedKeyword: str(data.detectedKeyword),
    detectedLanguage: str(data.detectedLanguage),
    predictedAction: str(data.predictedAction),
    predictedConfidence: num(data.predictedConfidence),
    modelVersion: str(data.modelVersion),
    notifiedContactIds: strings(data.notifiedContactIds),
    // Kept even though the files are not on this phone: they are the record
    // that audio was captured. The player says where it lives instead.
    evidencePaths: strings(data.evidencePaths),
    locationTrack,
    resolvedAt: num(data.resolvedAt),
    // It came from Firestore, so Firestore already has this state.
    synced: true,
  };
}

/**
 * Which remote events to write to the device.
 *
 * - **Anything already on the phone is left alone.** The local copy is either
 *   identical or newer — an unsynced change waiting in the outbox — and
 *   overwriting it would silently lose that change.
 * - **An emergency still open and recent is skipped.** It may be running on
 *   another phone right now. Copying it here would make the next launch adopt
 *   it as this phone's live emergency and start recording. Once it is closed it
 *   is restored like any other. An open event *older* than the recovery window
 *   is restored, and the next launch closes it out as abandoned, exactly as it
 *   would a local one.
 */
export function eventsToRestore(
  remote: EmergencyEvent[],
  localIds: ReadonlySet<string>,
  now: number
): EmergencyEvent[] {
  return remote.filter((event) => {
    if (localIds.has(event.id)) return false;
    const open = event.status === 'ACTIVE' || event.status === 'NOTIFIED';
    return !(open && isEventLive(event.createdAt, now));
  });
}
