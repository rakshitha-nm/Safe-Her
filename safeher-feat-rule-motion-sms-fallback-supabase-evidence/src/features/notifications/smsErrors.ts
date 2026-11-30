/**
 * Android SMS failure codes, translated into something actionable.
 *
 * `SmsManager` reports "GENERIC_FAILURE" for a wide range of unrelated
 * conditions, which tells the user nothing. These map each code to the thing
 * that most often causes it and what to do about it.
 *
 * Pure and dependency-free so the mapping is directly testable.
 */

export interface SmsFailure {
  /** Shown to the user. */
  message: string;
  /** Whether retrying with an explicit SIM is worth attempting. */
  retryWithSim: boolean;
  /** Whether handing over to the messaging app is likely to work instead. */
  offerComposer: boolean;
}

const FAILURES: Record<string, SmsFailure> = {
  // The catch-all. On Indian dual-SIM phones this is most often no default SMS
  // SIM having been chosen, which is why an explicit-SIM retry comes first.
  GENERIC_FAILURE: {
    message:
      'The network rejected the message. If your phone has two SIMs, set a default SIM for SMS in Android settings.',
    retryWithSim: true,
    offerComposer: true,
  },
  NO_SERVICE: {
    message: 'No mobile network. The message could not be sent.',
    retryWithSim: false,
    offerComposer: true,
  },
  RADIO_OFF: {
    message: 'The phone radio is off — check airplane mode.',
    retryWithSim: false,
    offerComposer: true,
  },
  NULL_PDU: {
    message: 'The message could not be encoded for sending.',
    retryWithSim: false,
    offerComposer: true,
  },
  LIMIT_EXCEEDED: {
    message: 'Android has rate-limited SMS from this app. Try again shortly.',
    retryWithSim: false,
    offerComposer: true,
  },
  FDN_CHECK_FAILURE: {
    message: 'Fixed Dialling Numbers is on, and this contact is not on the allowed list.',
    retryWithSim: false,
    offerComposer: true,
  },
  PERMISSION_DENIED: {
    message: 'SafeHer does not have permission to send SMS.',
    retryWithSim: false,
    offerComposer: true,
  },
  INVALID_ARGUMENTS: {
    message: 'That contact number is not in a form the network accepts.',
    retryWithSim: false,
    offerComposer: false,
  },
  NOT_SUPPORTED: {
    message: 'This device cannot send SMS.',
    retryWithSim: false,
    offerComposer: false,
  },
};

const UNKNOWN: SmsFailure = {
  message: 'The message could not be sent.',
  retryWithSim: true,
  offerComposer: true,
};

/** Matches on the code Android reported, wherever it appears in the message. */
export function describeSmsFailure(reason: string): SmsFailure {
  const upper = reason.toUpperCase();
  for (const [code, failure] of Object.entries(FAILURES)) {
    if (upper.includes(code) || upper.includes(code.replace(/_/g, ' '))) return failure;
  }
  return UNKNOWN;
}

/** True when at least one failure suggests an explicit-SIM retry. */
export function shouldRetryWithSim(reasons: string[]): boolean {
  return reasons.some((reason) => describeSmsFailure(reason).retryWithSim);
}
