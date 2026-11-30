import * as SQLite from 'expo-sqlite';

import type {
  CapturedLocation,
  EmergencyEvent,
  EmergencyStatus,
  LocationFailure,
  ThreatScores,
  TriggerType,
} from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'sqlite';
const DB_NAME = 'safeher.db';
const SCHEMA_VERSION = 5;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Local event store.
 *
 * An emergency is written here before any network call, so that losing
 * connectivity, the process, or the Firebase write cannot lose the record. The
 * `synced` column doubles as the outbox: anything with synced = 0 still needs to
 * reach Firestore.
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) dbPromise = open();
  return dbPromise;
}

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await migrate(db);
  return db;
}

async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= SCHEMA_VERSION) return;

  if (current < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS emergency_events (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        trigger_type TEXT NOT NULL,
        trigger_reasons TEXT NOT NULL DEFAULT '[]',
        latitude REAL,
        longitude REAL,
        location_accuracy REAL,
        location_captured_at INTEGER,
        location_failure TEXT,
        motion_score REAL,
        voice_score REAL,
        threat_score REAL,
        detected_keyword TEXT,
        detected_language TEXT,
        notified_contact_ids TEXT NOT NULL DEFAULT '[]',
        resolved_at INTEGER,
        synced INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_events_user_created
        ON emergency_events (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_events_unsynced
        ON emergency_events (user_id, synced);
    `);
  }

  if (current < 2) {
    // Evidence arrived in Phase 8. Existing rows default to an empty list, so an
    // upgrade never loses an event that was recorded before the column existed.
    await db.execAsync(
      `ALTER TABLE emergency_events ADD COLUMN evidence_paths TEXT NOT NULL DEFAULT '[]'`
    );
  }

  if (current < 3) {
    // Training data (Phase A). Samples live in their own table rather than a
    // JSON blob on the session so a long recording does not have to be parsed
    // in full to count it, and so deletion is a single indexed statement.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS training_sessions (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        label TEXT NOT NULL,
        subject TEXT NOT NULL,
        device_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        sample_count INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'RECORDED',
        uploaded_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS training_samples (
        session_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        t INTEGER NOT NULL,
        ax REAL NOT NULL, ay REAL NOT NULL, az REAL NOT NULL,
        gx REAL NOT NULL, gy REAL NOT NULL, gz REAL NOT NULL,
        PRIMARY KEY (session_id, seq)
      );
      CREATE INDEX IF NOT EXISTS idx_training_sessions_user
        ON training_sessions (user_id, created_at DESC);
    `);
  }

  if (current < 4) {
    // Prediction provenance (Phase D). Existing rows keep NULL, which reads as
    // "no model was involved" — correct for every event recorded before this.
    await db.execAsync(`
      ALTER TABLE emergency_events ADD COLUMN predicted_action TEXT;
      ALTER TABLE emergency_events ADD COLUMN predicted_confidence REAL;
      ALTER TABLE emergency_events ADD COLUMN model_version TEXT;
    `);
  }

  if (current < 5) {
    // Live location track during an emergency. Existing rows default to an
    // empty list, which reads correctly as "no track was recorded".
    await db.execAsync(
      `ALTER TABLE emergency_events ADD COLUMN location_track TEXT NOT NULL DEFAULT '[]'`
    );
  }

  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  logger.info(SCOPE, `Migrated local database to v${SCHEMA_VERSION}`);
}

interface EventRow {
  id: string;
  user_id: string;
  created_at: number;
  status: string;
  trigger_type: string;
  trigger_reasons: string;
  latitude: number | null;
  longitude: number | null;
  location_accuracy: number | null;
  location_captured_at: number | null;
  location_failure: string | null;
  motion_score: number | null;
  voice_score: number | null;
  threat_score: number | null;
  detected_keyword: string | null;
  detected_language: string | null;
  predicted_action: string | null;
  predicted_confidence: number | null;
  model_version: string | null;
  notified_contact_ids: string;
  evidence_paths: string | null;
  location_track: string | null;
  resolved_at: number | null;
  synced: number;
}

/** Tolerant JSON parse — a corrupted column must not break the history screen. */
function parseStringArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    logger.warn(SCOPE, 'Discarding malformed JSON column');
    return [];
  }
}

/** Tolerant parse — a corrupted track must not break the history screen. */
function parseTrack(value: string): CapturedLocation[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is CapturedLocation =>
        typeof p === 'object' &&
        p !== null &&
        typeof (p as CapturedLocation).latitude === 'number' &&
        typeof (p as CapturedLocation).longitude === 'number'
    );
  } catch {
    logger.warn(SCOPE, 'Discarding a malformed location track');
    return [];
  }
}

function toEvent(row: EventRow): EmergencyEvent {
  const location: CapturedLocation | null =
    row.latitude !== null && row.longitude !== null
      ? {
          latitude: row.latitude,
          longitude: row.longitude,
          accuracy: row.location_accuracy,
          capturedAt: row.location_captured_at ?? row.created_at,
        }
      : null;

  const scores: ThreatScores = {
    motion: row.motion_score,
    voice: row.voice_score,
    threat: row.threat_score,
  };

  return {
    id: row.id,
    userId: row.user_id,
    createdAt: row.created_at,
    status: row.status as EmergencyStatus,
    triggerType: row.trigger_type as TriggerType,
    triggerReasons: parseStringArray(row.trigger_reasons),
    location,
    locationFailure: row.location_failure as LocationFailure | null,
    scores,
    detectedKeyword: row.detected_keyword,
    detectedLanguage: row.detected_language,
    predictedAction: row.predicted_action,
    predictedConfidence: row.predicted_confidence,
    modelVersion: row.model_version,
    notifiedContactIds: parseStringArray(row.notified_contact_ids),
    evidencePaths: parseStringArray(row.evidence_paths ?? '[]'),
    locationTrack: parseTrack(row.location_track ?? '[]'),
    resolvedAt: row.resolved_at,
    synced: row.synced === 1,
  };
}

/** Inserts or replaces an event. Called on every state change. */
export async function saveEvent(event: EmergencyEvent): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO emergency_events (
      id, user_id, created_at, status, trigger_type, trigger_reasons,
      latitude, longitude, location_accuracy, location_captured_at, location_failure,
      motion_score, voice_score, threat_score, detected_keyword, detected_language,
      predicted_action, predicted_confidence, model_version,
      notified_contact_ids, evidence_paths, location_track, resolved_at, synced
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      event.id,
      event.userId,
      event.createdAt,
      event.status,
      event.triggerType,
      JSON.stringify(event.triggerReasons),
      event.location?.latitude ?? null,
      event.location?.longitude ?? null,
      event.location?.accuracy ?? null,
      event.location?.capturedAt ?? null,
      event.locationFailure,
      event.scores.motion,
      event.scores.voice,
      event.scores.threat,
      event.detectedKeyword,
      event.detectedLanguage,
      event.predictedAction,
      event.predictedConfidence,
      event.modelVersion,
      JSON.stringify(event.notifiedContactIds),
      JSON.stringify(event.evidencePaths),
      JSON.stringify(event.locationTrack),
      event.resolvedAt,
      event.synced ? 1 : 0,
    ]
  );
}

export async function getEvent(id: string): Promise<EmergencyEvent | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<EventRow>(
    'SELECT * FROM emergency_events WHERE id = ?',
    [id]
  );
  return row ? toEvent(row) : null;
}

export async function listEvents(userId: string, limit = 50): Promise<EmergencyEvent[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<EventRow>(
    'SELECT * FROM emergency_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
    [userId, limit]
  );
  return rows.map(toEvent);
}

/**
 * Every event still open, newest first. Used to recover on launch.
 *
 * All of them, not just the newest: an emergency is only closed by the user
 * marking themselves safe, so abandoned ones accumulate. Returning one at a
 * time meant each launch resurrected the next in the pile, and the user could
 * never get to the end of it.
 */
export async function listOpenEvents(userId: string): Promise<EmergencyEvent[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<EventRow>(
    `SELECT * FROM emergency_events
     WHERE user_id = ? AND status IN ('ACTIVE','NOTIFIED')
     ORDER BY created_at DESC`,
    [userId]
  );
  return rows.map(toEvent);
}

/** Ids of every event on the device for a user, however old. Used by restore. */
export async function listEventIds(userId: string): Promise<string[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM emergency_events WHERE user_id = ?',
    [userId]
  );
  return rows.map((row) => row.id);
}

/** The outbox: events whose current state has not reached Firestore. */
export async function listUnsyncedEvents(userId: string): Promise<EmergencyEvent[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<EventRow>(
    'SELECT * FROM emergency_events WHERE user_id = ? AND synced = 0 ORDER BY created_at ASC',
    [userId]
  );
  return rows.map(toEvent);
}

export async function markSynced(id: string, synced: boolean): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE emergency_events SET synced = ? WHERE id = ?', [
    synced ? 1 : 0,
    id,
  ]);
}
