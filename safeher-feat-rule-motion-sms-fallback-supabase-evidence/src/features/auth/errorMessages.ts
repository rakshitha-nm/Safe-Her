/**
 * Firebase error code -> user-facing message.
 *
 * Pure and free of Firebase imports so the mapping can be tested directly.
 * `errors.ts` keeps the `instanceof FirebaseError` narrowing and delegates here.
 *
 * Two different philosophies live in this table on purpose:
 *
 *  - **Credential failures are deliberately vague.** Distinguishing "no such
 *    account" from "wrong password" tells an attacker which emails are
 *    registered.
 *  - **Setup failures are maximally specific.** They are developer errors, not
 *    user errors, and a generic message for a console setting nobody switched on
 *    wastes hours.
 */
const MESSAGES: Record<string, string> = {
  // Credentials — all three must return the identical string.
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/user-not-found': 'Incorrect email or password.',
  'auth/wrong-password': 'Incorrect email or password.',

  'auth/invalid-email': 'That email address is not valid.',
  'auth/email-already-in-use': 'An account already exists with this email address.',
  'auth/weak-password': 'Choose a stronger password — at least 8 characters.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/requires-recent-login': 'Sign in again to complete this change.',

  // Connectivity.
  'auth/network-request-failed': 'No internet connection. Check your network and try again.',
  unavailable: 'Cannot reach the server. Check your connection and try again.',
  'permission-denied':
    'The database rejected that request. Deploy the security rules with: firebase deploy --only firestore:rules',

  // Project setup — name the exact step.
  'auth/configuration-not-found':
    'Firebase Authentication is not set up for this project yet.\n\nFirebase Console → Build → Authentication → Get started → enable Email/Password.',
  'auth/operation-not-allowed':
    'Email/Password sign-in is switched off for this project.\n\nFirebase Console → Authentication → Sign-in method → enable Email/Password.',
  'auth/admin-restricted-operation':
    'Public sign-up is disabled for this project.\n\nFirebase Console → Authentication → Settings → allow new account creation.',
  'auth/api-key-not-valid-please-pass-a-valid-api-key':
    'The Firebase API key is not valid. Check EXPO_PUBLIC_FIREBASE_API_KEY in .env, then restart with: npx expo start --clear',
  'auth/invalid-api-key':
    'The Firebase API key is not valid. Check EXPO_PUBLIC_FIREBASE_API_KEY in .env, then restart with: npx expo start --clear',
  'auth/app-not-authorized':
    'This app is not authorised to use Firebase Authentication with the configured API key.',
  'auth/unauthorized-domain':
    'This domain is not authorised for sign-in. Add it under Authentication → Settings → Authorized domains.',
};

export const FALLBACK_MESSAGE = 'Something went wrong. Please try again.';

/** Returns null when the code has no mapping, so the caller can log it. */
export function messageForCode(code: string): string | null {
  return MESSAGES[code] ?? MESSAGES[code.replace(/^auth\//, '')] ?? null;
}
