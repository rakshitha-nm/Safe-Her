import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

import { captureLocation } from '@/features/location/locationService';
import { getDb } from '@/services/firebase/app';
import {
  listEventIds,
  listOpenEvents,
  listUnsyncedEvents,
  markSynced,
  saveEvent,
} from '@/database/sqlite';
import {
  eventsToRestore,
  fromFirestoreEvent,
  REMOTE_HISTORY_LIMIT,
} from '@/features/emergency/remoteEvents';
import { isEventLive } from '@/features/emergency/restorePolicy';
import {
  EMPTY_SCORES,
  type EmergencyEvent,
  type EmergencyStatus,
  type ThreatScores,
  type TriggerType,
} from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'emergencyService';

/** Time-ordered, collision-resistant enough for per-user event ids. */
export function newEventId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface CreateEventInput {
  userId: string;
  triggerType: TriggerType;
  triggerReasons?: string[];
  scores?: ThreatScores;
  detectedKeyword?: string | null;
  detectedLanguage?: string | null;
  predictedAction?: string | null;
  predictedConfidence?: number | null;
  modelVersion?: string | null;
}

/**
 * Creates an emergency event and commits it locally.
 *
 * Local first, deliberately: the record must survive a dead network, a killed
 * process, and a failed Firebase write. Everything after this point — location,
 * Firestore, notifications — is best-effort and independently retryable.
 */
export async function createEmergencyEvent(
  input: CreateEventInput
): Promise<EmergencyEvent> {
  const event: EmergencyEvent = {
    id: newEventId(),
    userId: input.userId,
    createdAt: Date.now(),
    status: 'ACTIVE',
    triggerType: input.triggerType,
    triggerReasons: input.triggerReasons ?? [],
    location: null,
    locationFailure: null,
    scores: input.scores ?? EMPTY_SCORES,
    detectedKeyword: input.detectedKeyword ?? null,
    detectedLanguage: input.detectedLanguage ?? null,
    predictedAction: input.predictedAction ?? null,
    predictedConfidence: input.predictedConfidence ?? null,
    modelVersion: input.modelVersion ?? null,
    notifiedContactIds: [],
    evidencePaths: [],
    locationTrack: [],
    resolvedAt: null,
    synced: false,
  };

  await saveEvent(event);
  logger.info(SCOPE, `Emergency event ${event.id} committed locally`);
  return event;
}

/** Adds a position to an event. Failure is recorded, never thrown. */
export async function attachLocation(event: EmergencyEvent): Promise<EmergencyEvent> {
  const result = await captureLocation();
  const updated: EmergencyEvent = result.ok
    ? { ...event, location: result.location, locationFailure: null, synced: false }
    : { ...event, location: null, locationFailure: result.failure, synced: false };

  await saveEvent(updated);
  return updated;
}

export function isEventOpen(event: EmergencyEvent): boolean {
  return event.status === 'ACTIVE' || event.status === 'NOTIFIED';
}

export async function recordNotifiedContacts(
  event: EmergencyEvent,
  contactIds: string[]
): Promise<EmergencyEvent> {
  const merged = Array.from(new Set([...event.notifiedContactIds, ...contactIds]));
  const updated: EmergencyEvent = {
    ...event,
    notifiedContactIds: merged,
    // Who was reached is worth recording even after the emergency ends — a send
    // in flight when the user marks themselves safe still lands. Promoting the
    // status is not: doing so reopened a RESOLVED event, and an event that is
    // open in the database is one the next launch treats as a live emergency.
    status: merged.length > 0 && isEventOpen(event) ? 'NOTIFIED' : event.status,
    synced: false,
  };
  await saveEvent(updated);
  return updated;
}

export async function closeEvent(
  event: EmergencyEvent,
  status: Extract<EmergencyStatus, 'RESOLVED' | 'CANCELLED'>
): Promise<EmergencyEvent> {
  const updated: EmergencyEvent = {
    ...event,
    status,
    resolvedAt: Date.now(),
    synced: false,
  };
  await saveEvent(updated);
  return updated;
}

/**
 * Closes open events too old to still be happening, and returns those left.
 *
 * Run before recovery on every launch. Nothing else ever closes an emergency
 * the user walked away from, so without this they pile up in the database and
 * each launch adopts one — which is what made the home screen report an
 * emergency in progress long after every real one had ended.
 *
 * They are closed as CANCELLED rather than RESOLVED: the user never said they
 * were safe, and the record should not claim otherwise. `resolvedAt` is set to
 * the end of the window rather than now, so the history does not show an event
 * that apparently ran for a week.
 */
export async function closeAbandonedEvents(
  userId: string,
  now = Date.now()
): Promise<EmergencyEvent[]> {
  const open = await listOpenEvents(userId);
  const live: EmergencyEvent[] = [];

  for (const event of open) {
    if (isEventLive(event.createdAt, now)) {
      live.push(event);
      continue;
    }
    const closed: EmergencyEvent = {
      ...event,
      status: 'CANCELLED',
      resolvedAt: event.resolvedAt ?? event.createdAt,
      synced: false,
    };
    await saveEvent(closed);
    void syncEvent(closed);
    logger.info(SCOPE, `Closed abandoned emergency ${event.id}`);
  }

  return live;
}

function toFirestore(event: EmergencyEvent) {
  return {
    id: event.id,
    userId: event.userId,
    createdAt: event.createdAt,
    status: event.status,
    triggerType: event.triggerType,
    triggerReasons: event.triggerReasons,
    latitude: event.location?.latitude ?? null,
    longitude: event.location?.longitude ?? null,
    locationAccuracy: event.location?.accuracy ?? null,
    // Needed to restore the event exactly; without it a restored fix could
    // only guess when it was taken.
    locationCapturedAt: event.location?.capturedAt ?? null,
    locationFailure: event.locationFailure,
    motionScore: event.scores.motion,
    voiceScore: event.scores.voice,
    threatScore: event.scores.threat,
    detectedKeyword: event.detectedKeyword,
    detectedLanguage: event.detectedLanguage,
    predictedAction: event.predictedAction,
    predictedConfidence: event.predictedConfidence,
    modelVersion: event.modelVersion,
    notifiedContactIds: event.notifiedContactIds,
    evidencePaths: event.evidencePaths,
    locationTrack: event.locationTrack,
    resolvedAt: event.resolvedAt,
    syncedAt: serverTimestamp(),
  };
}

/**
 * Pushes one event to Firestore. Returns whether it succeeded; the caller keeps
 * going either way, and the row stays in the outbox until it lands.
 */
export async function syncEvent(event: EmergencyEvent): Promise<boolean> {
  try {
    await setDoc(
      doc(getDb(), 'users', event.userId, 'emergencyEvents', event.id),
      toFirestore(event),
      { merge: true }
    );
    await markSynced(event.id, true);
    return true;
  } catch (error) {
    logger.warn(SCOPE, `Sync failed for ${event.id}; left in outbox`, error);
    return false;
  }
}

/**
 * Copies the account's past emergencies from Firestore onto this device.
 *
 * History is read from the device, so without this a reinstall showed an empty
 * history while every event was still in the account. Returns how many events
 * were added, or null when Firestore could not be read — offline, or signed out
 * — in which case nothing on the device is touched and the caller may retry.
 *
 * See remoteEvents.ts for what is restored and what is deliberately skipped.
 */
export async function restoreRemoteEvents(userId: string): Promise<number | null> {
  try {
    const snapshot = await getDocs(
      query(
        collection(getDb(), 'users', userId, 'emergencyEvents'),
        orderBy('createdAt', 'desc'),
        limit(REMOTE_HISTORY_LIMIT)
      )
    );

    const remote = snapshot.docs
      .map((document) => fromFirestoreEvent(document.id, document.data(), userId))
      .filter((event): event is EmergencyEvent => event !== null);

    const localIds = new Set(await listEventIds(userId));
    const missing = eventsToRestore(remote, localIds, Date.now());

    for (const event of missing) await saveEvent(event);

    if (missing.length > 0) {
      logger.info(SCOPE, `Restored ${missing.length} past emergency event(s) from the account`);
    }
    return missing.length;
  } catch (error) {
    logger.warn(SCOPE, 'Could not restore emergency history from Firestore', error);
    return null;
  }
}

/** Drains the outbox. Safe to call repeatedly; used on launch and reconnect. */
export async function flushOutbox(userId: string): Promise<number> {
  const pending = await listUnsyncedEvents(userId);
  if (pending.length === 0) return 0;

  let synced = 0;
  for (const event of pending) {
    if (await syncEvent(event)) synced += 1;
  }
  if (synced > 0) logger.info(SCOPE, `Flushed ${synced}/${pending.length} queued events`);
  return synced;
}
