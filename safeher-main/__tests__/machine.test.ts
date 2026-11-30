import {
  INITIAL_STATE,
  isEmergencyOpen,
  reduce,
  verificationRemaining,
  type MachineAction,
  type MachineState,
} from '@/features/emergency/machine';
import { EMPTY_SCORES } from '@/types/emergency';

const SCORES = { motion: 0.82, voice: 0.91, threat: 0.86 };
const REASONS = ['Sudden movement detected', '"help" heard'];

function stateIn(phase: MachineState['phase'], overrides: Partial<MachineState> = {}) {
  return { ...INITIAL_STATE, phase, ...overrides };
}

describe('monitoring transitions', () => {
  it('starts monitoring only from IDLE', () => {
    expect(reduce(INITIAL_STATE, { type: 'START_MONITORING' }).phase).toBe('MONITORING');
  });

  it('does not disturb an open emergency', () => {
    const emergency = stateIn('EMERGENCY', { activeEventId: 'e1' });
    expect(reduce(emergency, { type: 'START_MONITORING' })).toBe(emergency);
    expect(reduce(emergency, { type: 'STOP_MONITORING' })).toBe(emergency);
  });

  it('escalates to SUSPICIOUS and back down when cleared', () => {
    const monitoring = stateIn('MONITORING');
    const suspicious = reduce(monitoring, {
      type: 'THREAT_SUSPICIOUS',
      scores: SCORES,
      reasons: REASONS,
    });
    expect(suspicious.phase).toBe('SUSPICIOUS');
    expect(suspicious.triggerReasons).toEqual(REASONS);

    const cleared = reduce(suspicious, { type: 'THREAT_CLEARED' });
    expect(cleared.phase).toBe('MONITORING');
    expect(cleared.scores).toEqual(EMPTY_SCORES);
    expect(cleared.triggerReasons).toEqual([]);
  });
});

describe('verification', () => {
  const high = {
    type: 'THREAT_HIGH' as const,
    scores: SCORES,
    reasons: REASONS,
    triggerType: 'MULTIMODAL' as const,
    verificationSeconds: 30,
    now: 1_000_000,
  };

  it('enters VERIFYING carrying the reasons that triggered it', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    expect(verifying.phase).toBe('VERIFYING');
    // The event records which modality fired, not a generic 'automatic'.
    expect(verifying.triggerType).toBe('MULTIMODAL');
    expect(verifying.triggerReasons).toEqual(REASONS);
    expect(verifying.verificationStartedAt).toBe(high.now);
  });

  it('derives the countdown from the start time, not a stored tick', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    expect(verificationRemaining(verifying, high.now)).toBe(30);
    expect(verificationRemaining(verifying, high.now + 10_000)).toBe(20);
    // Survives the app being suspended past the deadline.
    expect(verificationRemaining(verifying, high.now + 90_000)).toBe(0);
  });

  it('returns to MONITORING when cancelled, clearing the scores', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    const cancelled = reduce(verifying, { type: 'VERIFY_CANCELLED' });
    expect(cancelled.phase).toBe('MONITORING');
    expect(cancelled.activeEventId).toBeNull();
    expect(cancelled.scores).toEqual(EMPTY_SCORES);
    expect(cancelled.verificationSeconds).toBe(30);
  });

  it('becomes an EMERGENCY when the countdown expires', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    const emergency = reduce(verifying, { type: 'VERIFY_EXPIRED', eventId: 'evt-1' });
    expect(emergency.phase).toBe('EMERGENCY');
    expect(emergency.activeEventId).toBe('evt-1');
    expect(emergency.verificationStartedAt).toBeNull();
  });

  it('ignores expiry that arrives after cancellation', () => {
    const cancelled = stateIn('MONITORING');
    expect(reduce(cancelled, { type: 'VERIFY_EXPIRED', eventId: 'evt-1' })).toBe(cancelled);
  });

  it('ignores a high score while an emergency is already open', () => {
    const emergency = stateIn('EMERGENCY', { activeEventId: 'e1' });
    expect(reduce(emergency, high)).toBe(emergency);
  });
});

describe('manual SOS', () => {
  it('reaches EMERGENCY from every non-emergency phase', () => {
    const phases = ['IDLE', 'MONITORING', 'SUSPICIOUS', 'VERIFYING', 'RESOLVED'] as const;
    for (const phase of phases) {
      const next = reduce(stateIn(phase), { type: 'MANUAL_SOS', eventId: 'sos-1' });
      expect(next.phase).toBe('EMERGENCY');
      expect(next.triggerType).toBe('MANUAL_SOS');
      expect(next.activeEventId).toBe('sos-1');
    }
  });

  it('carries no trigger reasons or scores', () => {
    const next = reduce(stateIn('SUSPICIOUS', { scores: SCORES, triggerReasons: REASONS }), {
      type: 'MANUAL_SOS',
      eventId: 'sos-1',
    });
    expect(next.triggerReasons).toEqual([]);
    expect(next.scores).toEqual(EMPTY_SCORES);
  });

  it('never opens a second event while one is already open', () => {
    for (const phase of ['EMERGENCY', 'NOTIFIED'] as const) {
      const open = stateIn(phase, { activeEventId: 'first' });
      const next = reduce(open, { type: 'MANUAL_SOS', eventId: 'second' });
      expect(next.activeEventId).toBe('first');
      expect(next).toBe(open);
    }
  });
});

describe('resolution', () => {
  it('moves EMERGENCY to NOTIFIED once contacts are alerted', () => {
    const emergency = stateIn('EMERGENCY', { activeEventId: 'e1' });
    expect(reduce(emergency, { type: 'CONTACTS_NOTIFIED' }).phase).toBe('NOTIFIED');
  });

  it('only marks NOTIFIED from EMERGENCY', () => {
    const monitoring = stateIn('MONITORING');
    expect(reduce(monitoring, { type: 'CONTACTS_NOTIFIED' })).toBe(monitoring);
  });

  it('resolves from EMERGENCY and from NOTIFIED', () => {
    for (const phase of ['EMERGENCY', 'NOTIFIED'] as const) {
      expect(reduce(stateIn(phase, { activeEventId: 'e1' }), { type: 'RESOLVED' }).phase).toBe(
        'RESOLVED'
      );
    }
  });

  it('cannot resolve a phase with no open event', () => {
    const monitoring = stateIn('MONITORING');
    expect(reduce(monitoring, { type: 'RESOLVED' })).toBe(monitoring);
  });

  it('RESET clears everything but keeps the configured countdown', () => {
    const resolved = stateIn('RESOLVED', { activeEventId: 'e1', verificationSeconds: 45 });
    const reset = reduce(resolved, { type: 'RESET' });
    expect(reset.phase).toBe('IDLE');
    expect(reset.activeEventId).toBeNull();
    expect(reset.verificationSeconds).toBe(45);
  });
});

describe('isEmergencyOpen', () => {
  it('is true only for EMERGENCY and NOTIFIED', () => {
    const open: MachineState['phase'][] = ['EMERGENCY', 'NOTIFIED'];
    const closed: MachineState['phase'][] = [
      'IDLE',
      'MONITORING',
      'SUSPICIOUS',
      'VERIFYING',
      'RESOLVED',
    ];
    open.forEach((p) => expect(isEmergencyOpen(stateIn(p))).toBe(true));
    closed.forEach((p) => expect(isEmergencyOpen(stateIn(p))).toBe(false));
  });
  /**
   * Regression: a spoken trigger showed a proper countdown the first time and a
   * frozen zero every time after. The machine had been stranded in VERIFYING
   * with an expired `verificationStartedAt`, and THREAT_HIGH was swallowed
   * there, so the deadline never moved.
   */
  describe('a repeated trigger after an orphaned countdown', () => {
    const high = (now: number): MachineAction => ({
      type: 'THREAT_HIGH',
      scores: { motion: null, voice: 0.9, threat: 0.9 },
      reasons: ['Distress keyword heard'],
      triggerType: 'VOICE',
      verificationSeconds: 20,
      now,
    });

    const monitoring = reduce(INITIAL_STATE, { type: 'START_MONITORING' });

    it('restarts a countdown whose deadline has already passed', () => {
      const stranded = reduce(monitoring, high(1_000));
      expect(verificationRemaining(stranded, 1_000)).toBe(20);

      // 60s later the countdown is long dead and the screen was never resolved.
      const retriggered = reduce(stranded, high(61_000));
      expect(retriggered.verificationStartedAt).toBe(61_000);
      expect(verificationRemaining(retriggered, 61_000)).toBe(20);
    });

    // The keyword keeps scoring high for several ticks. Restarting the deadline
    // on each one would mean it never arrived.
    it('does not restart a countdown that is still running', () => {
      const verifying = reduce(monitoring, high(1_000));
      const again = reduce(verifying, high(3_000));
      expect(again.verificationStartedAt).toBe(1_000);
      expect(verificationRemaining(again, 3_000)).toBe(18);
    });

    it('still ignores a high score once an emergency is open', () => {
      const open = reduce(reduce(monitoring, high(1_000)), {
        type: 'VERIFY_EXPIRED',
        eventId: 'e1',
      });
      expect(reduce(open, high(61_000))).toBe(open);
    });
  });
});

describe('repeated distress during a countdown', () => {
  const high = {
    type: 'THREAT_HIGH' as const,
    scores: SCORES,
    reasons: REASONS,
    triggerType: 'VOICE' as const,
    verificationSeconds: 30,
    now: 1_000_000,
  };

  // Saying "help" again while the countdown runs is the user answering the
  // question it is asking. Waiting out the remaining seconds would delay help
  // for someone who has now said twice that they need it.
  it('collapses the remaining countdown to zero', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    expect(verificationRemaining(verifying, high.now)).toBe(30);

    const confirmed = reduce(verifying, { type: 'VERIFY_CONFIRMED' });
    expect(verificationRemaining(confirmed, high.now)).toBe(0);
  });

  // The phase deliberately does NOT change here: escalation still runs through
  // the single VERIFY_EXPIRED path that creates the event, so there is no second
  // route and no possibility of a second event.
  it('stays in VERIFYING so escalation keeps its single path', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    const confirmed = reduce(verifying, { type: 'VERIFY_CONFIRMED' });
    expect(confirmed.phase).toBe('VERIFYING');
    expect(confirmed.activeEventId).toBeNull();

    const emergency = reduce(confirmed, { type: 'VERIFY_EXPIRED', eventId: 'evt-1' });
    expect(emergency.phase).toBe('EMERGENCY');
    expect(emergency.activeEventId).toBe('evt-1');
  });

  it('keeps the trigger reasons and scores from the original detection', () => {
    const verifying = reduce(stateIn('MONITORING'), high);
    const confirmed = reduce(verifying, { type: 'VERIFY_CONFIRMED' });
    expect(confirmed.triggerReasons).toEqual(REASONS);
    expect(confirmed.scores).toEqual(SCORES);
    expect(confirmed.triggerType).toBe('VOICE');
  });

  it('is ignored outside a countdown', () => {
    for (const phase of ['IDLE', 'MONITORING', 'SUSPICIOUS', 'EMERGENCY', 'NOTIFIED'] as const) {
      const state = stateIn(phase);
      expect(reduce(state, { type: 'VERIFY_CONFIRMED' })).toBe(state);
    }
  });

  // The whole point: however many times a keyword is heard, one event.
  it('never opens a second event however many times it fires', () => {
    let state = reduce(stateIn('MONITORING'), high);
    for (let i = 0; i < 10; i += 1) {
      state = reduce(state, { type: 'VERIFY_CONFIRMED' });
      state = reduce(state, { ...high, now: high.now + i * 500 });
    }
    state = reduce(state, { type: 'VERIFY_EXPIRED', eventId: 'only-one' });
    expect(state.activeEventId).toBe('only-one');

    // Further detections during the open emergency change nothing at all.
    const during = reduce(state, { ...high, now: high.now + 9999 });
    expect(during).toBe(state);
  });
});

describe('recovering an emergency the app was killed during', () => {
  // Recovery used to reuse MANUAL_SOS, which relabelled every recovered voice
  // or motion emergency a manual one.
  it('keeps the trigger that actually raised it', () => {
    const recovered = reduce(INITIAL_STATE, {
      type: 'RECOVERED',
      eventId: 'e9',
      triggerType: 'VOICE',
      notified: false,
    });
    expect(recovered.phase).toBe('EMERGENCY');
    expect(recovered.activeEventId).toBe('e9');
    expect(recovered.triggerType).toBe('VOICE');
  });

  // An event whose contacts were already messaged must not drop back to
  // EMERGENCY, or the machine would offer to notify them a second time.
  it('lands in NOTIFIED when contacts had already been messaged', () => {
    const recovered = reduce(INITIAL_STATE, {
      type: 'RECOVERED',
      eventId: 'e9',
      triggerType: 'MULTIMODAL',
      notified: true,
    });
    expect(recovered.phase).toBe('NOTIFIED');
  });

  it('never displaces an emergency already open in this session', () => {
    const open = stateIn('EMERGENCY', { activeEventId: 'live' });
    const action: MachineAction = {
      type: 'RECOVERED',
      eventId: 'stale',
      triggerType: 'MOTION',
      notified: false,
    };
    expect(reduce(open, action)).toBe(open);
  });
});
