import { Directory, File, Paths } from 'expo-file-system';
import { deleteObject as deleteFirebaseObject, getDownloadURL, getStorage, ref } from 'firebase/storage';

import { saveEvent } from '@/database/sqlite';
import {
  clipIdentity,
  EVIDENCE_DIRNAME,
  isRemotePath,
  isSupabasePath,
  supabaseEvidencePath,
  supabaseObjectKey,
} from '@/features/evidence/evidencePaths';
import { getFirebaseApp } from '@/services/firebase/app';
import {
  deleteObject,
  isSupabaseConfigured,
  signedUrl,
  StorageError,
  uploadObject,
} from '@/services/supabase/storage';
import type { EmergencyEvent } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'evidenceService';

/** How long an evidence clip runs. Short by design — this is corroboration. */
export const EVIDENCE_DURATION_MS = 20_000;

/**
 * Emergency evidence.
 *
 * **Device-first.** The clip is written to app storage and recorded on the event
 * immediately; uploading to Supabase Storage is a second step. An upload
 * failure — no network, no bucket, denied policy — must never lose the
 * recording, so the local copy is kept even after a successful upload.
 *
 * Supabase rather than Cloud Storage for Firebase, because the latter requires
 * the Blaze billing plan and this project is on Spark.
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
  | { uploaded: true; remotePath: string }
  | { uploaded: false; reason: string };

/**
 * Copies a locally stored clip to Supabase Storage.
 *
 * Never throws and never removes the local copy — that copy stays as a cache
 * for playback and as the fallback if the upload never succeeds. Returns the
 * path to record on the event; the caller swaps it in with
 * `replaceEvidencePath`, against the *latest* event rather than a snapshot.
 */
export async function uploadEvidence(
  event: EmergencyEvent,
  localUri: string
): Promise<UploadOutcome> {
  if (!isSupabaseConfigured()) {
    return { uploaded: false, reason: 'Cloud backup is not configured in this build.' };
  }
  const filename = localUri.split('/').pop() ?? `audio-${Date.now()}.m4a`;
  const remotePath = supabaseEvidencePath(event.userId, event.id, filename);

  try {
    await uploadObject(localUri, supabaseObjectKey(remotePath), 'audio/mp4');
    logger.info(SCOPE, `Evidence uploaded for ${event.id}`);
    return { uploaded: true, remotePath };
  } catch (error) {
    const reason = describeUploadFailure(error);
    logger.warn(SCOPE, `Evidence upload skipped: ${reason}`, error);
    return { uploaded: false, reason };
  }
}

function describeUploadFailure(error: unknown): string {
  const status = error instanceof StorageError ? error.status : 0;
  if (status === 401 || status === 403) {
    return 'Cloud storage rejected the upload. The clip is saved on this device only.';
  }
  if (status === 404) {
    return 'The evidence bucket does not exist yet. The clip is saved on this device only.';
  }
  return 'Could not upload — it will be retried. The clip is saved on this device.';
}

/** The on-device copy of a clip, if this phone has one. */
function localCopy(path: string): File | null {
  if (!isRemotePath(path)) {
    const file = new File(path);
    return file.exists ? file : null;
  }
  const identity = clipIdentity(path);
  if (!identity) return null;
  const file = new File(evidenceDirectory(identity.eventId), identity.filename);
  return file.exists ? file : null;
}

/**
 * A playable source for a clip, wherever it lives.
 *
 * The local copy wins when present: it plays offline and costs no request.
 * Otherwise an uploaded clip is streamed from a short-lived signed URL — which
 * is what makes recordings playable after a reinstall or on another phone.
 */
export async function getEvidenceUrl(path: string): Promise<string | null> {
  const local = localCopy(path);
  if (local) return local.uri;
  if (!isRemotePath(path)) return null;

  try {
    if (isSupabasePath(path)) return await signedUrl(supabaseObjectKey(path));
    return await getDownloadURL(ref(getStorage(getFirebaseApp()), path));
  } catch (error) {
    logger.warn(SCOPE, 'Could not resolve remote evidence URL', error);
    return null;
  }
}

/** Removes a clip everywhere it is stored. Used by the privacy controls. */
export async function deleteEvidence(path: string): Promise<void> {
  if (isSupabasePath(path)) {
    await deleteObject(supabaseObjectKey(path));
  } else if (isRemotePath(path)) {
    await deleteFirebaseObject(ref(getStorage(getFirebaseApp()), path));
  }
  localCopy(path)?.delete();
}

export { isRemotePath };
