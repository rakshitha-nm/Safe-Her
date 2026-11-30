import * as Device from 'expo-device';

import { getDatabase } from '@/database/sqlite';
import type {
  SessionStatus,
  TrainingLabel,
  TrainingSample,
  TrainingSession,
} from '@/types/training';
import { logger } from '@/utils/logger';

const SCOPE = 'trainingService';

/** Stable enough to distinguish phones in a dataset without identifying anyone. */
export function deviceId(): string {
  const parts = [Device.manufacturer, Device.modelName].filter(Boolean).join('-');
  return (parts || 'unknown-device').replace(/[^A-Za-z0-9-]/g, '');
}

export function newSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface SessionRow {
  id: string;
  user_id: string;
  label: string;
  subject: string;
  device_id: string;
  created_at: number;
  duration_ms: number;
  sample_count: number;
  status: string;
  uploaded_at: number | null;
}

function toSession(row: SessionRow): TrainingSession {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label as TrainingLabel,
    subject: row.subject,
    deviceId: row.device_id,
    createdAt: row.created_at,
    durationMs: row.duration_ms,
    sampleCount: row.sample_count,
    status: row.status as SessionStatus,
    uploadedAt: row.uploaded_at,
  };
}

/**
 * Persists a completed recording.
 *
 * Samples are inserted inside one transaction: a half-written session would be
 * worse than none, because its sample count would not match its rows and the
 * training pipeline would silently train on truncated windows.
 */
export async function saveSession(
  session: Omit<TrainingSession, 'status' | 'uploadedAt'>,
  samples: TrainingSample[]
): Promise<TrainingSession> {
  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR REPLACE INTO training_sessions
        (id, user_id, label, subject, device_id, created_at, duration_ms, sample_count, status, uploaded_at)
       VALUES (?,?,?,?,?,?,?,?, 'RECORDED', NULL)`,
      [
        session.id,
        session.userId,
        session.label,
        session.subject,
        session.deviceId,
        session.createdAt,
        session.durationMs,
        samples.length,
      ]
    );

    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      await db.runAsync(
        `INSERT OR REPLACE INTO training_samples
          (session_id, seq, t, ax, ay, az, gx, gy, gz) VALUES (?,?,?,?,?,?,?,?,?)`,
        [session.id, i, s.t, s.ax, s.ay, s.az, s.gx, s.gy, s.gz]
      );
    }
  });

  logger.info(SCOPE, `Saved session ${session.id} (${samples.length} samples, ${session.label})`);
  return { ...session, sampleCount: samples.length, status: 'RECORDED', uploadedAt: null };
}

export async function listSessions(userId: string): Promise<TrainingSession[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SessionRow>(
    'SELECT * FROM training_sessions WHERE user_id = ? ORDER BY created_at DESC',
    [userId]
  );
  return rows.map(toSession);
}

export async function getSessionSamples(sessionId: string): Promise<TrainingSample[]> {
  const db = await getDatabase();
  return db.getAllAsync<TrainingSample>(
    'SELECT t, ax, ay, az, gx, gy, gz FROM training_samples WHERE session_id = ? ORDER BY seq',
    [sessionId]
  );
}

export async function deleteSession(sessionId: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM training_samples WHERE session_id = ?', [sessionId]);
    await db.runAsync('DELETE FROM training_sessions WHERE id = ?', [sessionId]);
  });
  logger.info(SCOPE, `Deleted session ${sessionId}`);
}

export async function setSessionStatus(
  sessionId: string,
  status: SessionStatus,
  uploadedAt: number | null = null
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE training_sessions SET status = ?, uploaded_at = ? WHERE id = ?', [
    status,
    uploadedAt,
    sessionId,
  ]);
}

export interface DatasetSummary {
  sessions: number;
  samples: number;
  uploaded: number;
  byLabel: Record<string, number>;
  subjects: string[];
}

/** Drives the "what have I collected so far" panel and the upload screen. */
export function summarise(sessions: TrainingSession[]): DatasetSummary {
  const byLabel: Record<string, number> = {};
  const subjects = new Set<string>();
  let samples = 0;
  let uploaded = 0;

  for (const session of sessions) {
    byLabel[session.label] = (byLabel[session.label] ?? 0) + 1;
    subjects.add(session.subject);
    samples += session.sampleCount;
    if (session.status === 'UPLOADED') uploaded += 1;
  }

  return { sessions: sessions.length, samples, uploaded, byLabel, subjects: [...subjects] };
}
