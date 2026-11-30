import {
  emptyStats,
  escalationRate,
  escalationsPerHour,
  MAX_LOGGED_ESCALATIONS,
  recordAssessment,
  type SessionStats,
} from '@/features/threat/sessionStats';

const HOUR = 3_600_000;

function stats(over: Partial<SessionStats> = {}): SessionStats {
  return { ...emptyStats(), startedAt: 0, ...over };
}

describe('escalationsPerHour', () => {
  it('is null before a session starts', () => {
    expect(escalationsPerHour(stats({ startedAt: null }), HOUR)).toBeNull();
  });

  it('is null for a zero-length session, rather than dividing by zero', () => {
    expect(escalationsPerHour(stats({ startedAt: 100 }), 100)).toBeNull();
    expect(escalationsPerHour(stats({ startedAt: 100 }), 50)).toBeNull();
  });

  it('counts every non-normal level', () => {
    const s = stats({
      levelCounts: { NORMAL: 7000, SUSPICIOUS: 8, HIGH_RISK: 3, EMERGENCY: 1 },
    });
    expect(escalationsPerHour(s, HOUR)).toBeCloseTo(12);
  });

  it('scales with elapsed time', () => {
    const s = stats({ levelCounts: { NORMAL: 100, SUSPICIOUS: 6, HIGH_RISK: 0, EMERGENCY: 0 } });
    expect(escalationsPerHour(s, HOUR / 2)).toBeCloseTo(12);
    expect(escalationsPerHour(s, HOUR * 2)).toBeCloseTo(3);
  });
});

describe('escalationRate', () => {
  it('is null with nothing evaluated', () => {
    expect(escalationRate(stats())).toBeNull();
  });

  it('is zero when everything was normal', () => {
    expect(
      escalationRate(stats({ evaluated: 500, levelCounts: { NORMAL: 500, SUSPICIOUS: 0, HIGH_RISK: 0, EMERGENCY: 0 } }))
    ).toBe(0);
  });

  it('is the fraction that was not normal', () => {
    const s = stats({
      evaluated: 1000,
      levelCounts: { NORMAL: 950, SUSPICIOUS: 40, HIGH_RISK: 8, EMERGENCY: 2 },
    });
    expect(escalationRate(s)).toBeCloseTo(0.05);
  });

  it('is one when nothing was normal', () => {
    const s = stats({
      evaluated: 10,
      levelCounts: { NORMAL: 0, SUSPICIOUS: 10, HIGH_RISK: 0, EMERGENCY: 0 },
    });
    expect(escalationRate(s)).toBe(1);
  });
});

describe('recordAssessment', () => {
  it('counts a NORMAL assessment without logging an escalation', () => {
    const next = recordAssessment(stats(), 'NORMAL', 0.1, [], 1000);
    expect(next.evaluated).toBe(1);
    expect(next.levelCounts.NORMAL).toBe(1);
    expect(next.escalations).toHaveLength(0);
  });

  it('logs every non-normal assessment, newest first', () => {
    let s = stats();
    s = recordAssessment(s, 'SUSPICIOUS', 0.5, ['a'], 1000);
    s = recordAssessment(s, 'HIGH_RISK', 0.7, ['b'], 2000);
    expect(s.evaluated).toBe(2);
    expect(s.escalations.map((e) => e.level)).toEqual(['HIGH_RISK', 'SUSPICIOUS']);
    expect(s.escalations[0].at).toBe(2000);
  });

  it('does not mutate the stats it was given', () => {
    const before = stats();
    const after = recordAssessment(before, 'SUSPICIOUS', 0.5, [], 1000);
    expect(before.evaluated).toBe(0);
    expect(before.levelCounts.SUSPICIOUS).toBe(0);
    expect(after).not.toBe(before);
  });

  // A long monitoring session must not grow the log without bound.
  it('caps the escalation log', () => {
    let s = stats();
    for (let i = 0; i < MAX_LOGGED_ESCALATIONS + 50; i += 1) {
      s = recordAssessment(s, 'SUSPICIOUS', 0.5, [], i);
    }
    expect(s.escalations).toHaveLength(MAX_LOGGED_ESCALATIONS);
    expect(s.evaluated).toBe(MAX_LOGGED_ESCALATIONS + 50);
    // The newest entries are the ones kept.
    expect(s.escalations[0].at).toBe(MAX_LOGGED_ESCALATIONS + 49);
  });
});
