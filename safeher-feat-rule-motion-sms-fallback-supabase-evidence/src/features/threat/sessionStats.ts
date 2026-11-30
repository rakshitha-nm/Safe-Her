import type { ThreatLevel } from '@/types/threat';

/**
 * Monitoring session statistics — the false-alarm instrument.
 *
 * Kept in its own module, free of store and native-module imports, so the rate
 * calculations can be unit-tested directly. Running a session through ordinary
 * activity and reading these numbers is how the thresholds in
 * `features/threat/config.ts` get tuned against evidence rather than taste.
 */

export interface LoggedEscalation {
  at: number;
  level: ThreatLevel;
  score: number;
  reasons: string[];
}

export interface SessionStats {
  startedAt: number | null;
  evaluated: number;
  levelCounts: Record<ThreatLevel, number>;
  escalations: LoggedEscalation[];
}

/** Escalations kept for the report. Capped so a long run cannot grow unbounded. */
export const MAX_LOGGED_ESCALATIONS = 100;

export function emptyStats(): SessionStats {
  return {
    startedAt: null,
    evaluated: 0,
    levelCounts: { NORMAL: 0, SUSPICIOUS: 0, HIGH_RISK: 0, EMERGENCY: 0 },
    escalations: [],
  };
}

/** Escalations per hour. The headline number for false-alarm analysis. */
export function escalationsPerHour(stats: SessionStats, now: number): number | null {
  if (stats.startedAt === null) return null;
  const hours = (now - stats.startedAt) / 3_600_000;
  if (hours <= 0) return null;
  const escalated =
    stats.levelCounts.SUSPICIOUS + stats.levelCounts.HIGH_RISK + stats.levelCounts.EMERGENCY;
  return escalated / hours;
}

/** Fraction of assessments that were not NORMAL. */
export function escalationRate(stats: SessionStats): number | null {
  if (stats.evaluated === 0) return null;
  return (stats.evaluated - stats.levelCounts.NORMAL) / stats.evaluated;
}

/** Folds one assessment into the running totals. Pure, so it is testable. */
export function recordAssessment(
  stats: SessionStats,
  level: ThreatLevel,
  score: number,
  reasons: string[],
  at: number
): SessionStats {
  const levelCounts = { ...stats.levelCounts };
  levelCounts[level] += 1;

  const escalations =
    level === 'NORMAL'
      ? stats.escalations
      : [{ at, level, score, reasons }, ...stats.escalations].slice(0, MAX_LOGGED_ESCALATIONS);

  return { ...stats, evaluated: stats.evaluated + 1, levelCounts, escalations };
}
