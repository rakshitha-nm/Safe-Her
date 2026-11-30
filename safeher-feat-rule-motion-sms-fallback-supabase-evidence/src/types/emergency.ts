/** How an emergency began. */
export type TriggerType = 'MANUAL_SOS' | 'MOTION' | 'VOICE' | 'MULTIMODAL';

/** Lifecycle of a single emergency event. */
export type EmergencyStatus = 'ACTIVE' | 'NOTIFIED' | 'RESOLVED' | 'CANCELLED';

/** Phases of the emergency engine. See docs/threat-detection.md. */
export type EmergencyPhase =
  | 'IDLE'
  | 'MONITORING'
  | 'SUSPICIOUS'
  | 'VERIFYING'
  | 'EMERGENCY'
  | 'NOTIFIED'
  | 'RESOLVED';

export interface CapturedLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  capturedAt: number;
}

/** Why location is missing, recorded so the absence is explicit in the record. */
export type LocationFailure = 'PERMISSION_DENIED' | 'TIMEOUT' | 'UNAVAILABLE' | 'DISABLED';

export interface ThreatScores {
  motion: number | null;
  voice: number | null;
  threat: number | null;
}

/** One emergency event. Mirrored between SQLite and Firestore. */
export interface EmergencyEvent {
  id: string;
  userId: string;
  createdAt: number;
  status: EmergencyStatus;
  triggerType: TriggerType;
  /** Human-readable reasons, shown to the user. Empty for a manual SOS. */
  triggerReasons: string[];
  location: CapturedLocation | null;
  locationFailure: LocationFailure | null;
  scores: ThreatScores;
  detectedKeyword: string | null;
  detectedLanguage: string | null;
  /** The motion class the model reported, if motion contributed. */
  predictedAction: string | null;
  predictedConfidence: number | null;
  /**
   * Which model produced the prediction. Recorded on every event so a
   * detection can always be traced back to the weights that made it — without
   * this, an evaluation cannot distinguish a model regression from a data one.
   */
  modelVersion: string | null;
  /** Contact ids an alert was actually sent to, not merely attempted. */
  notifiedContactIds: string[];
  /** Storage paths of evidence captured after confirmation. Never before. */
  evidencePaths: string[];
  /**
   * Positions captured while the emergency was active, oldest first.
   *
   * Bounded — see MAX_TRACK_POINTS. A long emergency must not grow a document
   * until it exceeds Firestore's 1 MiB limit and stops syncing entirely.
   */
  locationTrack: CapturedLocation[];
  resolvedAt: number | null;
  /** False until the Firestore write for the current state has succeeded. */
  synced: boolean;
}

export const EMPTY_SCORES: ThreatScores = { motion: null, voice: null, threat: null };

/**
 * How many positions to keep. At one fix every 10 seconds this is roughly the
 * last 30 minutes, which is far more than a contact needs and still leaves the
 * event document tiny.
 */
export const MAX_TRACK_POINTS = 180;
