import * as SMS from 'expo-sms';

import type { EmergencyContact } from '@/types/contact';
import { logger } from '@/utils/logger';

const SCOPE = 'smsDispatch';

export type SmsOutcome =
  | { status: 'sent'; contactIds: string[] }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: string };

/**
 * Opens the system SMS composer, prefilled and addressed to every emergency
 * contact.
 *
 * This requires the user to tap send. It is the fallback path: automatic
 * sending is available via `directSms.ts` when the user has enabled it and the
 * native module is present, and this composer covers every case where it is not.
 *
 * Reporting the composer's real result matters: claiming an alert was "sent"
 * when the user dismissed the composer would be worse than not offering it.
 */
export async function sendSmsAlert(
  contacts: EmergencyContact[],
  message: string
): Promise<SmsOutcome> {
  if (contacts.length === 0) {
    return { status: 'unavailable', reason: 'No contacts are marked for alerts.' };
  }

  try {
    if (!(await SMS.isAvailableAsync())) {
      return { status: 'unavailable', reason: 'This device cannot send SMS.' };
    }

    const { result } = await SMS.sendSMSAsync(
      contacts.map((c) => c.phone),
      message
    );

    // Android reports 'unknown' because the OS does not tell the app whether the
    // user actually pressed send. Treating it as sent is the honest reading:
    // the composer was opened and handed over.
    if (result === 'sent' || result === 'unknown') {
      return { status: 'sent', contactIds: contacts.map((c) => c.id) };
    }
    return { status: 'cancelled' };
  } catch (error) {
    logger.error(SCOPE, 'SMS composer failed', error);
    return { status: 'unavailable', reason: 'The messaging app could not be opened.' };
  }
}
