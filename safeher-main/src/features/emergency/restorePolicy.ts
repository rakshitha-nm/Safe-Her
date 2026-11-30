import type { EmergencyPhase } from '@/types/emergency';
import type { MachineState } from '@/features/emergency/machine';

/**
 * What is worth restoring after the app is killed, and when a restored
 * countdown is too old to honour.
 *
 * Pure and free of storage imports so it can be tested directly — Jest cannot
 * transform AsyncStorage, and this is the part with the actual decisions in it.
 */

/**
 * SQLite already holds confirmed emergency *events*. What it cannot hold is an
 * in-flight VERIFYING countdown, which exists only in memory — so that is
 * precisely the phase persistence has to cover.
 *
 * SUSPICIOUS is deliberately excluded: it is derived from live sensor data that
 * no longer exists after a restart, so restoring it would assert something the
 * app cannot currently observe.
 */
const RESTORABLE: EmergencyPhase[] = ['VERIFYING', 'EMERGENCY', 'NOTIFIED'];

export function isRestorable(phase: EmergencyPhase): boolean {
  return RESTORABLE.includes(phase);
}

/**
 * True when a restored countdown's deadline passed while the app was not
 * running.
 *
 * Such a countdown must not simply resume: the app was not there to honour it,
 * so resuming would either fire an emergency for something minutes old or show
 * a negative timer. The caller reports it instead.
 */
export function hasVerificationExpired(machine: MachineState, now: number): boolean {
  if (machine.phase !== 'VERIFYING' || machine.verificationStartedAt === null) return false;
  return now - machine.verificationStartedAt > machine.verificationSeconds * 1000;
}

/**
 * How recently an open event must have started for reopening the app to put the
 * user back into it.
 *
 * An emergency is only ever closed by the user tapping "I'm safe", so any
 * emergency the app was killed during — or that was raised while testing —
 * stays ACTIVE in the database forever. Without a bound, every launch from then
 * on reopens it: the home screen shows "Emergency in progress", and evidence
 * recording starts the moment the app opens, for an emergency that ended days
 * ago. Resolving it only surfaces the next one down.
 *
 * Fifteen minutes is long enough to cover a crash and a relaunch during a real
 * emergency, and short enough that nothing older is mistaken for one still
 * happening.
 */
export const RECOVERY_WINDOW_MS = 15 * 60 * 1000;

/**
 * True when an open event is recent enough to still be the emergency the user
 * is living through, rather than an abandoned record.
 *
 * A future `createdAt` — a phone whose clock moved backwards — counts as recent:
 * the failure that matters is ignoring a live emergency, not adopting a stale
 * one.
 */
export function isEventLive(createdAt: number, now: number): boolean {
  return now - createdAt < RECOVERY_WINDOW_MS;
}
