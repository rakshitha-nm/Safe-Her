import {
  enforceSingleSegment,
  shortMapsLink,
  shortenName,
  toGsm7,
} from '@/features/notifications/smsFormat';
import type { EmergencyEvent } from '@/types/emergency';

/**
 * The text sent to trusted contacts.
 *
 * Every message is built to fit a **single SMS**. At one update every ten
 * seconds a message that spills into two segments doubles the bill and arrives
 * split, so length is a hard constraint rather than a preference — see
 * smsFormat.ts for why the real limit is often 70 characters, not 160.
 *
 * Messages are numbered so a contact can see at a glance that updates are still
 * arriving, and spot one that never did.
 *
 * Threat scores, detected keywords and transcripts are deliberately absent. A
 * contact needs to know who, that they need help, and where — not what the
 * classifier output.
 */

/** Below this, a change is GPS jitter rather than movement. */
export const SIGNIFICANT_MOVE_M = 30;

/**
 * The first alert.
 *
 * Deliberately the same shape as the updates that follow, and deliberately
 * without a timestamp. `toLocaleTimeString` on recent Android inserts a narrow
 * no-break space before AM/PM, which is absent from GSM-7 and silently switched
 * the whole message to UCS-2 — halving the limit to 70 characters and pushing
 * this message to two segments. `SmsManager.sendTextMessage` cannot send a
 * multi-segment message; it fails with `GENERIC_FAILURE`, which is why the very
 * first alert failed while every later one succeeded.
 *
 * The time was never worth much anyway: an SMS carries its own received-at
 * timestamp on the recipient's phone.
 */
export function composeAlertMessage(event: EmergencyEvent, userName: string): string {
  const name = shortenName(userName);

  if (event.location) {
    return finalise(
      `${name} needs help. Loc 1: ` +
        shortMapsLink(event.location.latitude, event.location.longitude)
    );
  }
  return finalise(`${name} needs help. ${describeMissingLocation(event)}`);
}

/**
 * Last gate before a message is handed to Android.
 *
 * Sanitises to GSM-7 and guarantees a single segment, because the send path
 * cannot split one and reports a failure that names none of this.
 */
function finalise(text: string): string {
  return enforceSingleSegment(toGsm7(text));
}

/**
 * A follow-up while the emergency is still running.
 *
 * Drops everything the contact already knows from the first message, leaving
 * only what changed. That is what keeps it inside one segment alongside a link.
 */
export function composeLocationUpdate(
  event: EmergencyEvent,
  userName: string,
  updateNumber: number,
  movedMetres: number | null = null
): string {
  const name = shortenName(userName);
  const position = updateNumber + 1; // the first alert was Loc 1

  if (!event.location) {
    return finalise(`${name} needs help. Loc ${position}: no GPS fix.`);
  }

  // "Same place" matters at a ten-second cadence: without it a contact cannot
  // tell a stationary person from a stale message.
  const movement =
    movedMetres === null
      ? ''
      : movedMetres >= SIGNIFICANT_MOVE_M
        ? ` (+${Math.round(movedMetres)}m)`
        : ' (same spot)';

  return finalise(
    `${name} needs help. Loc ${position}${movement}: ` +
      shortMapsLink(event.location.latitude, event.location.longitude)
  );
}

function describeMissingLocation(event: EmergencyEvent): string {
  switch (event.locationFailure) {
    case 'PERMISSION_DENIED':
      return 'Location off (no permission).';
    case 'DISABLED':
      return 'Location switched off.';
    case 'TIMEOUT':
      return 'No GPS fix yet.';
    default:
      return 'Location unavailable.';
  }
}

/** Metres between two positions. Used to report movement between updates. */
export function distanceBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number }
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
