import type { EmergencyPhase, ThreatScores, TriggerType } from '@/types/emergency';
import { EMPTY_SCORES } from '@/types/emergency';

/**
 * The emergency state machine, as a pure reducer.
 *
 * Deliberately free of timers, clocks, storage and Firebase: every input is an
 * argument, so the whole machine can be tested exhaustively without a device.
 * `now` is passed in for the same reason.
 */

export interface MachineState {
  phase: EmergencyPhase;
  /** Id of the open event, or null. Guarantees at most one at a time. */
  activeEventId: string | null;
  triggerType: TriggerType | null;
  triggerReasons: string[];
  scores: ThreatScores;
  /** When VERIFYING began. The countdown is derived from this, never stored. */
  verificationStartedAt: number | null;
  verificationSeconds: number;
}

export const INITIAL_STATE: MachineState = {
  phase: 'IDLE',
  activeEventId: null,
  triggerType: null,
  triggerReasons: [],
  scores: EMPTY_SCORES,
  verificationStartedAt: null,
  verificationSeconds: 20,
};

export type MachineAction =
  | { type: 'START_MONITORING' }
  | { type: 'STOP_MONITORING' }
  | { type: 'THREAT_SUSPICIOUS'; scores: ThreatScores; reasons: string[] }
  | {
      type: 'THREAT_HIGH';
      scores: ThreatScores;
      reasons: string[];
      /** Which modality to credit — see fusionEngine.triggerTypeFor. */
      triggerType: TriggerType;
      verificationSeconds: number;
      now: number;
    }
  | { type: 'THREAT_CLEARED' }
  | { type: 'VERIFY_CANCELLED' }
  | { type: 'VERIFY_CONFIRMED' }
  | { type: 'VERIFY_EXPIRED'; eventId: string }
  | { type: 'MANUAL_SOS'; eventId: string }
  | {
      /** An emergency found still open in the database when the app started. */
      type: 'RECOVERED';
      eventId: string;
      triggerType: TriggerType;
      /** Whether contacts had already been messaged before the app died. */
      notified: boolean;
    }
  | { type: 'CONTACTS_NOTIFIED' }
  | { type: 'RESOLVED' }
  | { type: 'RESET' };

/** Phases in which an emergency event is open and must not be duplicated. */
const OPEN_PHASES: readonly EmergencyPhase[] = ['EMERGENCY', 'NOTIFIED'];

export function isEmergencyOpen(state: MachineState): boolean {
  return OPEN_PHASES.includes(state.phase);
}

/** Seconds left in verification. 0 once the deadline has passed. */
export function verificationRemaining(state: MachineState, now: number): number {
  if (state.phase !== 'VERIFYING' || state.verificationStartedAt === null) return 0;
  const elapsed = (now - state.verificationStartedAt) / 1000;
  return Math.max(0, Math.ceil(state.verificationSeconds - elapsed));
}

export function reduce(state: MachineState, action: MachineAction): MachineState {
  switch (action.type) {
    case 'START_MONITORING':
      // Monitoring must never disturb an emergency that is already open, but it
      // must be able to resume from RESOLVED. Otherwise, ending an emergency
      // without tapping "Done" (which sends RESET) left the machine stuck in
      // RESOLVED: the monitoring toggle read as on while every threat action was
      // silently discarded by the guards below.
      if (state.phase === 'IDLE' || state.phase === 'RESOLVED') {
        return { ...INITIAL_STATE, phase: 'MONITORING', verificationSeconds: state.verificationSeconds };
      }
      return state;

    case 'STOP_MONITORING':
      return state.phase === 'MONITORING' || state.phase === 'SUSPICIOUS'
        ? { ...INITIAL_STATE, verificationSeconds: state.verificationSeconds }
        : state;

    case 'THREAT_SUSPICIOUS':
      if (state.phase !== 'MONITORING' && state.phase !== 'SUSPICIOUS') return state;
      return {
        ...state,
        phase: 'SUSPICIOUS',
        scores: action.scores,
        triggerReasons: action.reasons,
      };

    case 'THREAT_HIGH': {
      // Only escalate from a monitoring phase. A high score arriving during an
      // open emergency updates nothing: the emergency already outranks it.
      //
      // VERIFYING is the subtle case. While a countdown is genuinely running,
      // repeated detections must be ignored: a spoken keyword keeps scoring
      // high for several ticks, and restarting the deadline each time would
      // mean it never arrived. But an *expired* VERIFYING state is not a
      // running countdown — it is an orphan, left behind when the screen went
      // away without cancelling or escalating (the back button, or a failed
      // `trigger`). Swallowing this action there stranded the machine in
      // VERIFYING with a dead `verificationStartedAt`, so every later
      // detection re-opened the screen on a countdown already at zero.
      const canStart =
        state.phase === 'MONITORING' ||
        state.phase === 'SUSPICIOUS' ||
        (state.phase === 'VERIFYING' && verificationRemaining(state, action.now) === 0);
      if (!canStart) return state;
      return {
        ...state,
        phase: 'VERIFYING',
        triggerType: action.triggerType,
        scores: action.scores,
        triggerReasons: action.reasons,
        verificationStartedAt: action.now,
        verificationSeconds: action.verificationSeconds,
      };
    }

    case 'THREAT_CLEARED':
      return state.phase === 'SUSPICIOUS'
        ? { ...state, phase: 'MONITORING', scores: EMPTY_SCORES, triggerReasons: [] }
        : state;

    case 'VERIFY_CANCELLED':
      if (state.phase !== 'VERIFYING') return state;
      return {
        ...INITIAL_STATE,
        phase: 'MONITORING',
        verificationSeconds: state.verificationSeconds,
      };

    case 'VERIFY_CONFIRMED':
      // A repeated distress signal during the countdown is the user answering
      // the question the countdown is asking. Waiting out the remaining seconds
      // would delay help for someone who has already said twice that they need
      // it. The deadline is moved into the past rather than the phase being
      // changed here, so escalation still runs through the single VERIFY_EXPIRED
      // path that creates the event — no second route, no second event.
      if (state.phase !== 'VERIFYING') return state;
      return {
        ...state,
        verificationStartedAt: state.verificationStartedAt
          ? state.verificationStartedAt - state.verificationSeconds * 1000
          : null,
      };

    case 'VERIFY_EXPIRED':
      if (state.phase !== 'VERIFYING') return state;
      return {
        ...state,
        phase: 'EMERGENCY',
        activeEventId: action.eventId,
        verificationStartedAt: null,
      };

    case 'MANUAL_SOS':
      // Manual SOS overrides every phase and every detection setting — but if an
      // emergency is already open it reuses that event rather than opening a
      // second one.
      if (isEmergencyOpen(state)) return state;
      return {
        ...state,
        phase: 'EMERGENCY',
        activeEventId: action.eventId,
        triggerType: 'MANUAL_SOS',
        triggerReasons: [],
        scores: EMPTY_SCORES,
        verificationStartedAt: null,
      };

    case 'RECOVERED':
      // Restored with the trigger that actually raised it and the phase its
      // stored record is in. Reusing MANUAL_SOS here relabelled every recovered
      // voice or motion emergency a manual one, and dropped an event back to
      // EMERGENCY after its contacts had already been messaged.
      if (isEmergencyOpen(state)) return state;
      return {
        ...INITIAL_STATE,
        phase: action.notified ? 'NOTIFIED' : 'EMERGENCY',
        activeEventId: action.eventId,
        triggerType: action.triggerType,
        verificationSeconds: state.verificationSeconds,
      };

    case 'CONTACTS_NOTIFIED':
      return state.phase === 'EMERGENCY' ? { ...state, phase: 'NOTIFIED' } : state;

    case 'RESOLVED':
      return isEmergencyOpen(state) ? { ...state, phase: 'RESOLVED' } : state;

    case 'RESET':
      return { ...INITIAL_STATE, verificationSeconds: state.verificationSeconds };

    default:
      return state;
  }
}
