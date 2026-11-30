/**
 * Invite codes that link a caretaker to a user.
 *
 * Pure and free of Firebase so it can be tested directly.
 *
 * The code is the only secret in the linking flow: any signed-in account can
 * look an invite up by its code, so the code must be impractical to guess. Eight
 * characters from a 31-symbol alphabet is ~8.5 × 10¹¹ possibilities, alive for
 * fifteen minutes and usable once. The alphabet drops 0/O, 1/I/L so a code read
 * aloud over the phone is not mistyped.
 */

export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;
export const INVITE_TTL_MS = 15 * 60 * 1000;

/** Must match the code pattern in firestore.rules. */
export const INVITE_CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/;

/**
 * A fresh code. `randomByte` is injectable for tests; production passes bytes
 * from `crypto.getRandomValues` where the runtime has it.
 */
export function generateInviteCode(randomByte: () => number): string {
  let code = '';
  while (code.length < INVITE_CODE_LENGTH) {
    const byte = randomByte() & 0xff;
    // Rejection sampling: 256 is not a multiple of 31, and taking the modulus of
    // every byte would make the first symbols measurably more likely.
    if (byte >= INVITE_ALPHABET.length * Math.floor(256 / INVITE_ALPHABET.length)) continue;
    code += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
  }
  return code;
}

/**
 * What the caretaker typed, as a code — or null if it cannot be one.
 *
 * Forgiving about the ways people actually enter a code they were read or sent:
 * lower case, and spaces or dashes between the two groups.
 */
export function normaliseInviteCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return INVITE_CODE_PATTERN.test(code) ? code : null;
}

/** Shown as two groups of four, which is easier to read out. */
export function formatInviteCode(code: string): string {
  return code.length === INVITE_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export type InviteProblem = 'NOT_FOUND' | 'EXPIRED' | 'USED' | 'OWN_INVITE';

/** Why an invite cannot be redeemed, or null when it can. */
export function inviteProblem(
  invite: { ownerUid: string; expiresAt: number; usedBy?: string | null } | null,
  redeemerUid: string,
  now: number
): InviteProblem | null {
  if (!invite) return 'NOT_FOUND';
  if (invite.ownerUid === redeemerUid) return 'OWN_INVITE';
  if (invite.usedBy) return 'USED';
  if (invite.expiresAt <= now) return 'EXPIRED';
  return null;
}

export function describeInviteProblem(problem: InviteProblem): string {
  switch (problem) {
    case 'NOT_FOUND':
      return 'No invite matches that code. Check it with her and try again.';
    case 'EXPIRED':
      return 'That code has expired. Ask her to create a new one — codes last 15 minutes.';
    case 'USED':
      return 'That code has already been used. Ask her to create a new one.';
    case 'OWN_INVITE':
      return 'That invite was created by this account.';
  }
}
