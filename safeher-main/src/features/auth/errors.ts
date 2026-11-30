import { FirebaseError } from 'firebase/app';

import { FALLBACK_MESSAGE, messageForCode } from '@/features/auth/errorMessages';
import { logger } from '@/utils/logger';

const SCOPE = 'authError';

/** Turns any thrown value into something worth showing a user. */
export function describeAuthError(error: unknown): string {
  if (error instanceof FirebaseError) {
    const message = messageForCode(error.code);
    if (message) return message;

    // An unmapped code must never vanish silently — that turns a one-line fix
    // into an hour of guessing, because the UI only shows the fallback.
    logger.warn(SCOPE, `Unmapped Firebase error code: ${error.code}`, error.message);
    return `${FALLBACK_MESSAGE}\n\n(${error.code})`;
  }

  if (error instanceof Error) {
    if (error.message.startsWith('Firebase is not configured')) return error.message;
    logger.warn(SCOPE, 'Non-Firebase error surfaced to the user', error.message);
  } else {
    logger.warn(SCOPE, 'Unknown error type surfaced to the user', error);
  }

  return FALLBACK_MESSAGE;
}
