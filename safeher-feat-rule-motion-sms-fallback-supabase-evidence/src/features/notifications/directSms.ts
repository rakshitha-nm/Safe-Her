import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

import { sendWithSimFallback } from '@/features/notifications/smsFallback';
import type { EmergencyContact } from '@/types/contact';
import { logger } from '@/utils/logger';

const SCOPE = 'directSms';

/**
 * Sends SMS without opening the messaging app.
 *
 * Android permits this: `SEND_SMS` is an ordinary runtime permission and
 * `SmsManager.sendTextMessage()` sends with no user interaction. Being the
 * default SMS app is *not* required — that requirement applies to reading and
 * writing the SMS provider, not to sending.
 *
 * Two things do constrain it, and both are documented in
 * docs/technical-limitations.md rather than hidden:
 *
 *  - **Google Play will not publish** an app using `SEND_SMS` unless it is the
 *    default SMS handler or has been granted a policy exception. That does not
 *    affect an academic build installed directly, but it does mean this app in
 *    its current form could not be listed.
 *  - **Android only.** iOS has no equivalent API at all.
 *
 * The native module is detected at runtime with `requireOptionalNativeModule`,
 * so a build without it — Expo Go, or a dev build made before this package was
 * added — degrades to the composer instead of throwing.
 */

/** Registered by expo-android-sms-sender. */
const NATIVE_MODULE_NAME = 'ExpoAndroidSmsSender';

export interface SimCard {
  id: number;
  displayName: string;
  carrierName: string;
  slotIndex?: number;
}

type SmsSenderModule = {
  sendSms(phoneNumber: string, text: string, simCardId?: number): Promise<void>;
  getSimCards(): Promise<SimCard[]>;
};

let cachedModule: SmsSenderModule | null | undefined;

export function directSmsSupported(): boolean {
  if (Platform.OS !== 'android') return false;
  return requireOptionalNativeModule(NATIVE_MODULE_NAME) !== null;
}

function getSender(): SmsSenderModule | null {
  if (cachedModule !== undefined) return cachedModule;

  if (!directSmsSupported()) {
    logger.info(SCOPE, 'Direct SMS unavailable in this build');
    cachedModule = null;
    return cachedModule;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-android-sms-sender') as SmsSenderModule;
    cachedModule = { sendSms: mod.sendSms, getSimCards: mod.getSimCards };
  } catch (error) {
    logger.warn(SCOPE, 'Direct SMS module present but failed to load', error);
    cachedModule = null;
  }
  return cachedModule;
}

export async function hasSendSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS);
  } catch {
    return false;
  }
}

/**
 * Asks for SEND_SMS.
 *
 * Requested only when the user turns automatic sending on — not at launch —
 * so the prompt arrives with the context that explains it.
 */
export async function requestSendSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS, {
      title: 'Allow SafeHer to send emergency messages',
      message:
        'SafeHer will text your trusted contacts automatically when an emergency is confirmed, so you do not have to unlock your phone and press send.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch (error) {
    logger.warn(SCOPE, 'SEND_SMS permission request failed', error);
    return false;
  }
}

export interface DirectSmsResult {
  /** Contacts the carrier accepted the message for. */
  sentContactIds: string[];
  failed: { contactId: string; reason: string }[];
  /** contactId -> SIM id, for contacts reached only by retrying on a specific SIM. */
  sentViaSim: Record<string, number>;
}

/**
 * Lists the SIMs available for sending.
 *
 * Returns an empty list rather than throwing: SIM enumeration needs
 * READ_PHONE_STATE, and not having it must not stop an ordinary send.
 */
export async function listSimCards(): Promise<SimCard[]> {
  const sender = getSender();
  if (!sender) return [];
  try {
    return await sender.getSimCards();
  } catch (error) {
    logger.info(SCOPE, 'SIM cards could not be listed', error);
    return [];
  }
}

export type DirectSmsOutcome =
  | { status: 'sent'; result: DirectSmsResult }
  | { status: 'unsupported'; reason: string }
  | { status: 'permission-denied' };

/**
 * Sends to each contact individually.
 *
 * One failure must not stop the rest: a wrong number for one contact should not
 * prevent the others being reached, so every result is collected and reported
 * rather than the first error being thrown.
 */
export async function sendDirectSms(
  contacts: EmergencyContact[],
  message: string
): Promise<DirectSmsOutcome> {
  const sender = getSender();
  if (!sender) {
    return {
      status: 'unsupported',
      reason:
        'Automatic sending is not available in this build. Rebuild the development client to enable it.',
    };
  }

  if (!(await hasSendSmsPermission())) {
    return { status: 'permission-denied' };
  }

  // A SIM-related failure (a modem error, a dual-SIM phone with no default SMS
  // SIM, a SIM with no SMS balance) is retried on every SIM in turn before the
  // contact is given up on. See smsFallback.ts for the policy.
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const result = await sendWithSimFallback(
    contacts.map((c) => c.id),
    (contactId, simId) => sender.sendSms(byId.get(contactId)!.phone, message, simId),
    listSimCards,
    (contactId, reason, sim) =>
      logger.warn(
        SCOPE,
        `Could not text ${contactId}${sim ? ` on SIM ${sim.displayName}` : ''}`,
        reason
      )
  );

  const viaSim = Object.keys(result.sentViaSim).length;
  logger.info(
    SCOPE,
    `Direct SMS: ${result.sentContactIds.length} sent` +
      (viaSim ? ` (${viaSim} after retrying on another SIM)` : '') +
      `, ${result.failed.length} failed`
  );
  return { status: 'sent', result };
}
