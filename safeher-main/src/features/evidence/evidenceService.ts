import { Directory, File, Paths } from 'expo-file-system';
import { deleteObject, getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';

import { saveEvent } from '@/database/sqlite';
import {
  EVIDENCE_DIRNAME,
  isRemotePath,
  remoteEvidencePath,
} from '@/features/evidence/evidencePaths';
import { syncEvent } from '@/features/emergency/emergencyService';
import { getFirebaseApp } from '@/services/firebase/app';
import type { EmergencyEvent } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'evidenceService';

/** How long an evidence clip runs. Short by design — this is corroboration. */
export const EVIDENCE_DURATION_MS = 20_000;

/**
 * Emergency evidence.
 *
 * **Device-first.** The clip is written to app storage and recorded on the event
 * immediately; uploading to Cloud Storage is an optional second step. That
 * ordering matters for three reasons:
 *
 *  1. Cloud Storage for Firebase requires the Blaze billing plan (since
 *     3 Feb 2026), so a project on the free Spark plan has no bucket at all.
 *     Evidence still works fully without one.
 *  2. Audio that never leaves the phone is a stronger privacy position than
 *     audio uploaded and then protected by rules.
 *  3. An upload failure — no network, no bucket, denied rules — must never lose
 *     the recording.
 *
 * Two privacy rules are enforced regardless of where the clip ends up:
 * nothing is captured before an emergency is **confirmed**, and only a path is
 * recorded on the event, never a public URL.
 */

function evidenceDirectory(eventId: string): Directory {
  // Paths.document, not Paths.cache: the OS may evict the cache under storage
  // pressure, and evidence for an emergency is not disposable.
  return new Directory(Paths.document, EVIDENCE_DIRNAME, eventId);
}

/**
 * Moves the recorder's temporary file into permanent app storage and records it
 * on the event. This is what makes the clip durable, and it happens before any
 * network call is attempted.
 */
export async function persistEvidenceLocally(
  event: EmergencyEvent,
  temporaryUri: string
): Promise<EmergencyEvent> {
  const directory = evidenceDirectory(event.id);
  if (!directory.exists) directory.create({ intermediates: true });

  const filename = `audio-${Date.now()}.m4a`;
  const destination = new File(directory, filename);

  const source = new File(temporaryUri);
  source.move(destination);

  const updated: EmergencyEvent = {
    ...event,
    evidencePaths: [...event.evidencePaths, destination.uri],
    synced: false,
  };
  await saveEvent(updated);
  logger.info(SCOPE, `Evidence stored on device for ${event.id}`);
  return updated;
}

export type UploadOutcome =
  | { uploaded: true; event: EmergencyEvent }
  | { uploaded: false; reason: string };

/**
 * Optionally copies a locally stored clip to Cloud Storage.
 *
 * Never throws and never removes the local copy. A project without a Storage
 * bucket returns a clear reason rather than an error, because that is a normal
 * configuration on the free plan, not a fault.
 */
export async function uploadEvidence(
  event: EmergencyEvent,
  localUri: string
): Promise<UploadOutcome> {
  const filename = localUri.split('/').pop() ?? `audio-${Date.now()}.m4a`;
  const path = remoteEvidencePath(event.userId, event.id, filename);

  try {
    const response = await fetch(localUri);
    const blob = await response.blob();

    await uploadBytes(ref(getStorage(getFirebaseApp()), path), blob, {
      contentType: 'audio/m4a',
      customMetadata: { eventId: event.id },
    });

    const updated: EmergencyEvent = {
      ...event,
      evidencePaths: [...event.evidencePaths, path],
      synced: false,
    };
    await saveEvent(updated);
    void syncEvent(updated);
    logger.info(SCOPE, `Evidence uploaded for ${event.id}`);
    return { uploaded: true, event: updated };
  } catch (error) {
    const reason = describeUploadFailure(error);
    logger.warn(SCOPE, `Evidence upload skipped: ${reason}`, error);
    return { uploaded: false, reason };
  }
}

function describeUploadFailure(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  if (code.includes('unauthorized') || code.includes('unauthenticated')) {
    return 'Storage rejected the upload. Deploy storage.rules, or leave evidence on this device.';
  }
  if (code.includes('retry-limit') || code.includes('unknown')) {
    return 'No Cloud Storage bucket for this project. The clip is saved on this device only.';
  }
  return 'Could not upload. The clip is saved on this device only.';
}

/** A playable source for a clip, wherever it lives. */
export async function getEvidenceUrl(path: string): Promise<string | null> {
  if (!isRemotePath(path)) return path;
  try {
    return await getDownloadURL(ref(getStorage(getFirebaseApp()), path));
  } catch (error) {
    logger.warn(SCOPE, 'Could not resolve remote evidence URL', error);
    return null;
  }
}

/** Removes a clip from wherever it is stored. Used by the privacy controls. */
export async function deleteEvidence(path: string): Promise<void> {
  if (isRemotePath(path)) {
    await deleteObject(ref(getStorage(getFirebaseApp()), path));
    return;
  }
  const file = new File(path);
  if (file.exists) file.delete();
}

export { isRemotePath };
