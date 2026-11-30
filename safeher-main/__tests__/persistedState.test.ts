import {
  hasVerificationExpired,
  isEventLive,
  isRestorable,
  RECOVERY_WINDOW_MS,
} from '@/features/emergency/restorePolicy';
import { INITIAL_STATE, type MachineState } from '@/features/emergency/machine';

describe('isRestorable', () => {
  // SQLite holds confirmed events. What it cannot hold is an in-flight
  // VERIFYING countdown, which exists only in memory — so that is exactly the
  // phase persistence has to cover.
  it('restores the phases that would otherwise be lost', () => {
    const restorable: MachineState['phase'][] = ['VERIFYING', 'EMERGENCY', 'NOTIFIED'];
    restorable.forEach((phase) => expect(isRestorable(phase)).toBe(true));
  });

  it('does not restore phases equivalent to a fresh start', () => {
    const transient: MachineState['phase'][] = ['IDLE', 'MONITORING', 'SUSPICIOUS', 'RESOLVED'];
    transient.forEach((phase) => expect(isRestorable(phase)).toBe(false));
  });

  // Restoring SUSPICIOUS would be actively wrong: it is derived from live
  // sensor data that no longer exists after a restart.
  it('never restores SUSPICIOUS, which is derived from live sensor data', () => {
    expect(isRestorable('SUSPICIOUS')).toBe(false);
  });
});

describe('hasVerificationExpired', () => {
  const T0 = 1_000_000;
  const verifying: MachineState = {
    ...INITIAL_STATE,
    phase: 'VERIFYING',
    verificationStartedAt: T0,
    verificationSeconds: 20,
  };

  it('is false while the countdown is still running', () => {
    expect(hasVerificationExpired(verifying, T0)).toBe(false);
    expect(hasVerificationExpired(verifying, T0 + 19_000)).toBe(false);
  });

  it('is false exactly on the deadline', () => {
    expect(hasVerificationExpired(verifying, T0 + 20_000)).toBe(false);
  });

  // The case this exists for: the process died mid-countdown and the user
  // reopened the app much later. Resuming would fire something long stale.
  it('is true once the deadline has passed', () => {
    expect(hasVerificationExpired(verifying, T0 + 20_001)).toBe(true);
    expect(hasVerificationExpired(verifying, T0 + 600_000)).toBe(true);
  });

  it('is false for phases that have no countdown', () => {
    for (const phase of ['EMERGENCY', 'NOTIFIED', 'IDLE'] as const) {
      expect(hasVerificationExpired({ ...verifying, phase }, T0 + 600_000)).toBe(false);
    }
  });

  it('is false when no start time was recorded', () => {
    expect(
      hasVerificationExpired({ ...verifying, verificationStartedAt: null }, T0 + 600_000)
    ).toBe(false);
  });
});

describe('isEventLive', () => {
  const NOW = 1_700_000_000_000;

  it('adopts an emergency the app was killed moments ago', () => {
    expect(isEventLive(NOW - 30_000, NOW)).toBe(true);
  });

  // The bug this exists to stop: nothing but the user closes an emergency, so
  // one abandoned during testing stayed ACTIVE forever and every later launch
  // reported an emergency in progress and started recording for it.
  it('does not adopt an emergency from days ago', () => {
    expect(isEventLive(NOW - 3 * 24 * 60 * 60 * 1000, NOW)).toBe(false);
  });

  it('treats the window as exclusive at its edge', () => {
    expect(isEventLive(NOW - (RECOVERY_WINDOW_MS - 1), NOW)).toBe(true);
    expect(isEventLive(NOW - RECOVERY_WINDOW_MS, NOW)).toBe(false);
  });

  // Ignoring a live emergency is the worse failure of the two, so a clock that
  // moved backwards resolves in favour of adopting the event.
  it('adopts an event stamped in the future', () => {
    expect(isEventLive(NOW + 60_000, NOW)).toBe(true);
  });
});
