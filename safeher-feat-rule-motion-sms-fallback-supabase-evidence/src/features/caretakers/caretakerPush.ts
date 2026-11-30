import { describeTrigger } from '@/features/emergency/eventSummary';
import type { EmergencyEvent } from '@/types/emergency';

/**
 * Push messages from her phone to her caretakers' phones.
 *
 * Sent straight to Expo's push service — no server of our own — so it works on
 * Firebase's free plan. SMS remains the alert that does not depend on the
 * caretaker having installed anything; push is the richer, second channel.
 *
 * The builders are pure so the wording and routing can be tested.
 */

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/** Android channel the caretaker app creates before asking for a token. */
export const CARETAKER_CHANNEL_ID = 'caretaker-alerts';

/** Expo accepts at most 100 messages per request. */
const MAX_PER_REQUEST = 100;

export type CaretakerPushKind = 'emergency' | 'safe';

export interface CaretakerPushData {
  kind: CaretakerPushKind;
  ownerUid: string;
  eventId: string;
}

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: CaretakerPushData;
  sound: 'default';
  priority: 'high';
  channelId: string;
}

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && /^Expo(nent)?PushToken\[.+\]$/.test(token);
}

export function buildCaretakerMessages(
  tokens: (string | null)[],
  kind: CaretakerPushKind,
  event: EmergencyEvent,
  name: string
): ExpoPushMessage[] {
  const unique = Array.from(new Set(tokens.filter(isExpoPushToken)));
  const title = kind === 'emergency' ? `🚨 ${name} needs help` : `✅ ${name} is safe`;
  const body =
    kind === 'emergency'
      ? `${describeTrigger(event)}. Tap to see the location, recording and what triggered it.`
      : 'The emergency was marked as resolved.';

  return unique.map((to) => ({
    to,
    title,
    body,
    data: { kind, ownerUid: event.userId, eventId: event.id },
    sound: 'default',
    priority: 'high',
    channelId: CARETAKER_CHANNEL_ID,
  }));
}

/** Reads a tapped notification's payload, or null if it is not ours. */
export function caretakerPushData(response: unknown): CaretakerPushData | null {
  const data = (response as { notification?: { request?: { content?: { data?: unknown } } } })
    ?.notification?.request?.content?.data as Partial<CaretakerPushData> | undefined;
  if (!data) return null;
  if (data.kind !== 'emergency' && data.kind !== 'safe') return null;
  if (typeof data.ownerUid !== 'string' || typeof data.eventId !== 'string') return null;
  return { kind: data.kind, ownerUid: data.ownerUid, eventId: data.eventId };
}

/**
 * Hands messages to Expo. Returns how many Expo accepted — accepted, not
 * delivered: delivery is reported later through receipts, which a phone in an
 * emergency has no reason to wait for.
 */
export async function sendExpoPush(
  messages: ExpoPushMessage[],
  fetchImpl: typeof fetch = fetch
): Promise<number> {
  let accepted = 0;
  for (let i = 0; i < messages.length; i += MAX_PER_REQUEST) {
    const response = await fetchImpl(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + MAX_PER_REQUEST)),
    });
    if (!response.ok) throw new Error(`Expo push rejected the request (${response.status})`);
    const json = (await response.json()) as { data?: { status?: string }[] };
    accepted += (json.data ?? []).filter((ticket) => ticket.status === 'ok').length;
  }
  return accepted;
}
