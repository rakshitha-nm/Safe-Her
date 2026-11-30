import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';

import { getSessionSamples, setSessionStatus } from '@/features/training/trainingService';
import { getDb } from '@/services/firebase/app';
import {
  SAMPLES_PER_CHUNK,
  SAMPLE_TUPLE_ORDER,
  SAMPLE_TUPLE_WIDTH,
  flattenSamples,
  type TrainingSession,
} from '@/types/training';
import { logger } from '@/utils/logger';

const SCOPE = 'trainingUpload';

/**
 * Sends training sessions to Firestore, where the PC pipeline downloads them.
 *
 * **Firestore, not Cloud Storage.** Storage requires the Blaze billing plan
 * (since 3 Feb 2026) and a project on the free plan has no bucket at all, so an
 * upload there would fail outright. Firestore is free on Spark and easily large
 * enough: samples are written as fixed-order tuples rather than objects, which
 * avoids repeating seven field names per sample and keeps a 1000-sample chunk
 * near 80 KB against Firestore's 1 MiB document limit.
 *
 * Those tuples are written **flattened**. Firestore has no nested arrays, so a
 * chunk holding a list of 7-value rows is rejected by the client before it is
 * sent ("Nested arrays are not supported"). One flat list of `count * width`
 * numbers carries the same data and the reader reshapes it — see
 * `flattenSamples` and `ml-training/src/download_dataset.py`.
 */

export interface UploadProgress {
  sessionId: string;
  uploadedChunks: number;
  totalChunks: number;
}

export type UploadOutcome =
  | { ok: true; sessions: number; samples: number }
  | { ok: false; reason: string; uploaded: number };

function sessionRef(userId: string, sessionId: string) {
  return doc(getDb(), 'users', userId, 'trainingSessions', sessionId);
}

async function uploadSession(
  session: TrainingSession,
  onProgress?: (progress: UploadProgress) => void
): Promise<number> {
  const samples = await getSessionSamples(session.id);
  const chunkCount = Math.max(1, Math.ceil(samples.length / SAMPLES_PER_CHUNK));

  await setSessionStatus(session.id, 'UPLOADING');

  // Metadata first. If the upload dies midway the PC side sees chunkCount and
  // can tell the session is incomplete rather than training on a partial one.
  await setDoc(sessionRef(session.userId, session.id), {
    id: session.id,
    userId: session.userId,
    label: session.label,
    subject: session.subject,
    deviceId: session.deviceId,
    createdAt: session.createdAt,
    durationMs: session.durationMs,
    sampleCount: samples.length,
    chunkCount,
    sampleOrder: [...SAMPLE_TUPLE_ORDER],
    sampleWidth: SAMPLE_TUPLE_WIDTH,
    complete: false,
    uploadedAt: serverTimestamp(),
  });

  for (let index = 0; index < chunkCount; index += 1) {
    const slice = samples.slice(index * SAMPLES_PER_CHUNK, (index + 1) * SAMPLES_PER_CHUNK);
    const batch = writeBatch(getDb());
    batch.set(doc(sessionRef(session.userId, session.id), 'chunks', String(index)), {
      index,
      // `count` and `width` let the reader reshape the flat list, and let the
      // security rules cap a chunk by samples rather than by raw numbers.
      count: slice.length,
      width: SAMPLE_TUPLE_WIDTH,
      values: flattenSamples(slice),
    });
    await batch.commit();
    onProgress?.({ sessionId: session.id, uploadedChunks: index + 1, totalChunks: chunkCount });
  }

  // Only now is the session safe to train on.
  await setDoc(sessionRef(session.userId, session.id), { complete: true }, { merge: true });
  await setSessionStatus(session.id, 'UPLOADED', Date.now());

  logger.info(SCOPE, `Uploaded ${session.id}: ${samples.length} samples in ${chunkCount} chunk(s)`);
  return samples.length;
}

/**
 * Uploads every session not already sent.
 *
 * Sessions are independent, so one failure stops the run but keeps everything
 * already uploaded — re-running resumes rather than starting over.
 */
export async function uploadSessions(
  sessions: TrainingSession[],
  onProgress?: (progress: UploadProgress) => void
): Promise<UploadOutcome> {
  const pending = sessions.filter((s) => s.status !== 'UPLOADED');
  if (pending.length === 0) {
    return { ok: true, sessions: 0, samples: 0 };
  }

  let uploaded = 0;
  let samples = 0;

  for (const session of pending) {
    try {
      samples += await uploadSession(session, onProgress);
      uploaded += 1;
    } catch (error) {
      await setSessionStatus(session.id, 'FAILED');
      logger.error(SCOPE, `Upload failed for ${session.id}`, error);
      return {
        ok: false,
        uploaded,
        reason:
          error instanceof Error && error.message.includes('permission')
            ? 'Firestore rejected the upload. Deploy the rules with: firebase deploy --only firestore:rules'
            : 'Upload failed. Check your connection and try again — already-sent sessions are kept.',
      };
    }
  }

  return { ok: true, sessions: uploaded, samples };
}
