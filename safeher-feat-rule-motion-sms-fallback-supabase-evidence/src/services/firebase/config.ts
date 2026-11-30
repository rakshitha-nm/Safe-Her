/**
 * Firebase configuration, read from EXPO_PUBLIC_* environment variables.
 *
 * These values are not secrets — a Firebase web config is shipped to every
 * client by design, and access is controlled by Security Rules, not by hiding
 * the config. They live in .env so the repository stays portable between
 * Firebase projects, and so no project identifiers are committed.
 */

import { isPlaceholder } from './placeholders';

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

const RAW: Record<keyof FirebaseConfig, string | undefined> = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

/** Names of any config values that are missing or still placeholders. */
export function missingConfigKeys(): string[] {
  return (Object.keys(RAW) as (keyof FirebaseConfig)[]).filter((key) =>
    isPlaceholder(RAW[key])
  );
}

export function isFirebaseConfigured(): boolean {
  return missingConfigKeys().length === 0;
}

/**
 * Throws when configuration is incomplete. Called only from the Firebase
 * initialiser, so an unconfigured checkout surfaces one clear error rather than
 * an opaque Firebase internal failure.
 */
export function getFirebaseConfig(): FirebaseConfig {
  const missing = missingConfigKeys();
  if (missing.length > 0) {
    throw new Error(
      `Firebase is not configured. Missing or placeholder values for: ${missing.join(', ')}. ` +
        `Copy .env.example to .env and fill in your Firebase project's web app config, ` +
        `then restart the dev server with: npx expo start --clear`
    );
  }
  return RAW as FirebaseConfig;
}
