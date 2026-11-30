/**
 * Who an account belongs to.
 *
 * - `user` — the person SafeHer protects. Runs detection, records, alerts.
 * - `caretaker` — a family member who has been linked to a user. Sees that
 *   user's emergencies, location and recordings; runs no detection of their own.
 *
 * Fixed at registration. Accounts created before roles existed have no role
 * field and are users.
 */
export type UserRole = 'user' | 'caretaker';

/** Firestore: users/{uid} — owner-private. Never contains credentials. */
export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
}

/** Fields a user may supply at registration. */
export interface RegistrationInput {
  name: string;
  email: string;
  phone: string;
  password: string;
  role: UserRole;
}
