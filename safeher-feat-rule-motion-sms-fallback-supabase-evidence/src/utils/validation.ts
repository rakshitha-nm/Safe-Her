/**
 * Input validation. Pure functions returning either null (valid) or a
 * human-readable message, so they are directly unit-testable and the same
 * message can be shown under any field.
 */

export const MIN_PASSWORD_LENGTH = 8;

/**
 * Pragmatic email check. Deliberately not RFC 5322 — the authoritative check is
 * Firebase's own, and an over-strict client regex rejects valid addresses.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter your name.';
  if (trimmed.length < 2) return 'Name must be at least 2 characters.';
  if (trimmed.length > 60) return 'Name must be 60 characters or fewer.';
  return null;
}

export function validateEmail(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter your email address.';
  if (!EMAIL_RE.test(trimmed)) return 'Enter a valid email address.';
  return null;
}

export function validatePassword(value: string): string | null {
  if (!value) return 'Enter a password.';
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

export function validatePasswordConfirmation(
  password: string,
  confirmation: string
): string | null {
  if (!confirmation) return 'Re-enter your password.';
  if (password !== confirmation) return 'Passwords do not match.';
  return null;
}

/**
 * Phone numbers.
 *
 * Contacts are Indian mobile numbers, so the field asks for the ten national
 * digits and nothing else. Making the country code part of what the user types
 * only invites the three ways of writing it — 98765 43210, 098765 43210,
 * +91 98765 43210 — to end up stored side by side, and a number stored without
 * a country code is a number `SmsManager` cannot reliably dial. The prefix is
 * therefore applied here, once, on the way to storage.
 */

export const PHONE_COUNTRY_CODE = '+91';

/** Indian mobile numbers are exactly ten digits and begin 6, 7, 8 or 9. */
export const PHONE_NATIONAL_LENGTH = 10;
const NATIONAL_RE = /^[6-9]\d{9}$/;

/**
 * Reduces anything a user might type or paste to the ten national digits.
 *
 * Also accepts numbers that already carry a country code, so pasting
 * "+91 98765 43210" — or editing a contact saved before this field existed —
 * fills the field correctly rather than truncating to the wrong ten digits.
 * Trailing digits are dropped, never leading ones, so typing is never fought.
 */
export function toNationalPhoneDigits(value: string): string {
  let digits = value.replace(/\D/g, '');

  // Only strip a prefix when there is something left over to strip it from: a
  // half-typed "91" is the start of a real number, not a country code.
  if (digits.length > PHONE_NATIONAL_LENGTH && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length > PHONE_NATIONAL_LENGTH && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  return digits.slice(0, PHONE_NATIONAL_LENGTH);
}

export function validatePhone(value: string): string | null {
  const digits = toNationalPhoneDigits(value);
  if (!digits) return 'Enter a mobile number.';
  if (digits.length < PHONE_NATIONAL_LENGTH) {
    return `Enter all ${PHONE_NATIONAL_LENGTH} digits of the mobile number.`;
  }
  if (!NATIONAL_RE.test(digits)) {
    return 'Enter a valid mobile number. It should start with 6, 7, 8 or 9.';
  }
  return null;
}

/**
 * Storage form: always +91 followed by the ten national digits.
 *
 * Every write path — registration, profile edits, contacts — goes through this,
 * so an alert never has to guess how a number was typed.
 */
export function normalisePhone(value: string): string {
  return `${PHONE_COUNTRY_CODE}${toNationalPhoneDigits(value)}`;
}

/** True when every entry of a field->error map is null. */
export function isValid(errors: Record<string, string | null>): boolean {
  return Object.values(errors).every((e) => e === null);
}

/** Email is optional on a contact; only validated when something was typed. */
export function validateOptionalEmail(value: string): string | null {
  return value.trim() ? validateEmail(value) : null;
}

export function validateRelationship(value: string): string | null {
  return value.trim().length > 40 ? 'Keep the relationship under 40 characters.' : null;
}
