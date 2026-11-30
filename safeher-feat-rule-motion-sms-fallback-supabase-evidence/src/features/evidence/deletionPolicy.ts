import type { EmergencyEvent } from '@/types/emergency';

/**
 * When an emergency event may be deleted.
 *
 * Pure and free of Firebase imports so the policy can be tested directly — this
 * is a security rule expressed in TypeScript, and it must match the condition in
 * `firestore.rules` exactly.
 *
 * Two requirements are in tension: a user has a right to erase their own data,
 * and someone holding a stolen unlocked phone must not be able to wipe the
 * record of what just happened. The resolution is a delay.
 */

export const DELETION_DELAY_MS = 24 * 60 * 60 * 1000;

export function isDeletable(event: EmergencyEvent, now: number): boolean {
  if (event.status !== 'RESOLVED' && event.status !== 'CANCELLED') return false;
  if (event.resolvedAt === null) return false;
  return now > event.resolvedAt + DELETION_DELAY_MS;
}
