import { describeSmsFailure, shouldRetryWithSim } from '@/features/notifications/smsErrors';

describe('describeSmsFailure', () => {
  // "Generic failure" is what Android returns for a wide range of unrelated
  // conditions. On Indian dual-SIM phones it is most often no default SMS SIM,
  // which is why that is what the message names.
  it('turns GENERIC_FAILURE into something the user can act on', () => {
    const failure = describeSmsFailure('Generic failure');
    expect(failure.message).toContain('SIM');
    expect(failure.retryWithSim).toBe(true);
    expect(failure.offerComposer).toBe(true);
  });

  it('matches the code wherever it appears in the message', () => {
    expect(describeSmsFailure('Error: GENERIC_FAILURE at line 3').retryWithSim).toBe(true);
    expect(describeSmsFailure('generic failure').retryWithSim).toBe(true);
  });

  it('names the real cause for network conditions', () => {
    expect(describeSmsFailure('NO_SERVICE').message).toContain('No mobile network');
    expect(describeSmsFailure('RADIO_OFF').message).toContain('airplane mode');
    expect(describeSmsFailure('LIMIT_EXCEEDED').message).toContain('rate-limited');
  });

  // Retrying on another SIM cannot fix a bad number or a device with no SMS.
  it('does not suggest a SIM retry where it could not help', () => {
    for (const code of ['NO_SERVICE', 'RADIO_OFF', 'INVALID_ARGUMENTS', 'NOT_SUPPORTED']) {
      expect(describeSmsFailure(code).retryWithSim).toBe(false);
    }
  });

  // The composer is the last line of defence, so it is offered for everything
  // except failures it could not possibly fix either.
  it('offers the messaging app for anything a human could still send', () => {
    for (const code of ['GENERIC_FAILURE', 'NO_SERVICE', 'RADIO_OFF', 'PERMISSION_DENIED']) {
      expect(describeSmsFailure(code).offerComposer).toBe(true);
    }
    expect(describeSmsFailure('NOT_SUPPORTED').offerComposer).toBe(false);
    expect(describeSmsFailure('INVALID_ARGUMENTS').offerComposer).toBe(false);
  });

  it('falls back to a retry for an unrecognised code', () => {
    const failure = describeSmsFailure('something nobody has seen before');
    expect(failure.message).toBeTruthy();
    expect(failure.retryWithSim).toBe(true);
  });
});

describe('shouldRetryWithSim', () => {
  it('is true when any failure could be a SIM problem', () => {
    expect(shouldRetryWithSim(['NO_SERVICE', 'Generic failure'])).toBe(true);
  });

  it('is false when none could be', () => {
    expect(shouldRetryWithSim(['NO_SERVICE', 'RADIO_OFF'])).toBe(false);
  });

  it('is false for no failures at all', () => {
    expect(shouldRetryWithSim([])).toBe(false);
  });
});
