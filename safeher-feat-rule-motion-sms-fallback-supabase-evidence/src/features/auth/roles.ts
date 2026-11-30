import type { UserProfile, UserRole } from '@/types/user';

/**
 * Deciding which half of the app an account sees.
 *
 * Pure so the rules can be tested without Firebase.
 */

/** Anything that is not explicitly a caretaker is a user — including no value. */
export function parseRole(value: unknown): UserRole {
  return value === 'caretaker' ? 'caretaker' : 'user';
}

export interface RoleInputs {
  /** The profile document, or null when it is missing or could not be read. */
  profile: Pick<UserProfile, 'role'> | null;
  /** The role picked on the welcome screen for this sign-in, if any. */
  expected: UserRole | null;
  /** The role this device last saw for the account, if any. */
  cached: UserRole | null;
}

export type RoleDecision =
  | { kind: 'ok'; role: UserRole }
  /** Signed in through the wrong door: the account has the other role. */
  | { kind: 'mismatch'; actual: UserRole };

/**
 * The account's role.
 *
 * The profile is the authority. It is missing in exactly one ordinary case —
 * the moment after registration, before the profile write lands — and then the
 * role picked on the welcome screen is the one being registered. Failing all
 * else the account is a user: being shown the protection screens by mistake is
 * harmless, while hiding them from the person who needs them is not.
 */
export function decideRole({ profile, expected, cached }: RoleInputs): RoleDecision {
  if (profile) {
    if (expected && profile.role !== expected) return { kind: 'mismatch', actual: profile.role };
    return { kind: 'ok', role: profile.role };
  }
  return { kind: 'ok', role: expected ?? cached ?? 'user' };
}

export function describeRoleMismatch(actual: UserRole): string {
  return actual === 'caretaker'
    ? 'This is a caretaker account. Go back and choose "I\'m a caretaker" to sign in.'
    : 'This account belongs to a SafeHer user, not a caretaker. Go back and choose "I\'m the user" to sign in.';
}

export const ROLE_LABELS: Record<UserRole, string> = {
  user: 'User',
  caretaker: 'Caretaker',
};
