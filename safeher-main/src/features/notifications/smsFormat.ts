/**
 * Keeping emergency messages to one SMS.
 *
 * An SMS is 160 characters *only* in the GSM-7 alphabet. A single character
 * outside it — an em dash, a ± sign, a curly quote, any Devanagari — switches
 * the whole message to UCS-2, where the limit drops to **70**. That happens
 * silently: the message still sends, it just costs two or three segments and
 * arrives split.
 *
 * At one update every ten seconds that difference is the whole SMS bill, so
 * every outgoing message is sanitised and measured here.
 *
 * Pure and dependency-free, so the arithmetic is directly testable.
 */

/** 3GPP TS 23.038 GSM 7-bit default alphabet. */
const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';

/** These exist in GSM-7 but occupy two characters each. */
const GSM7_EXTENDED = '^{}\\[~]|€';

const BASIC = new Set(GSM7_BASIC);
const EXTENDED = new Set(GSM7_EXTENDED);

export const GSM7_SINGLE_LIMIT = 160;
export const UCS2_SINGLE_LIMIT = 70;

/**
 * Characters that look harmless but force UCS-2.
 *
 * The dangerous ones are invisible. Recent Android ICU versions format times as
 * "08:00\u202FPM" using a NARROW NO-BREAK SPACE — indistinguishable on screen
 * from an ordinary space, absent from GSM-7, and enough on its own to halve the
 * character budget of every message containing a timestamp.
 */
const SUBSTITUTIONS: Record<string, string> = {
  '\u2014': '-',
  '\u2013': '-',
  '\u00B1': '+/-',
  '\u2019': "'",
  '\u2018': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2026': '...',
  '\u00B7': '.',
  '\u00D7': 'x',
  '\u00B0': ' deg',
};

/** Every Unicode space that is not the plain one. All collapse to U+0020. */
const NON_GSM_SPACES =
  /[\u00A0\u1680\u2000-\u200B\u202F\u205F\u3000\uFEFF]/g;

export function isGsm7(text: string): boolean {
  for (const char of text) {
    if (!BASIC.has(char) && !EXTENDED.has(char)) return false;
  }
  return true;
}

/**
 * Replaces typographic characters with GSM-7 equivalents.
 *
 * Deliberately does **not** strip characters it cannot map — a name in
 * Devanagari must survive intact even though it costs segments. Losing a
 * person's name from an emergency message to save an SMS would be the wrong
 * trade.
 */
export function toGsm7(text: string): string {
  let out = '';
  for (const char of text.replace(NON_GSM_SPACES, ' ')) {
    out += SUBSTITUTIONS[char] ?? char;
  }
  return out;
}

/** Billable length: extended characters count double in GSM-7. */
export function gsm7Length(text: string): number {
  let length = 0;
  for (const char of text) length += EXTENDED.has(char) ? 2 : 1;
  return length;
}

export function smsSegments(text: string): number {
  if (isGsm7(text)) {
    const length = gsm7Length(text);
    if (length <= GSM7_SINGLE_LIMIT) return 1;
    return Math.ceil(length / 153); // concatenated segments lose 7 chars to the header
  }
  if (text.length <= UCS2_SINGLE_LIMIT) return 1;
  return Math.ceil(text.length / 67);
}

/**
 * Shortest link that opens the right place in any maps app.
 *
 * `maps.google.com/?q=` is 21 characters shorter than the `/maps/search/?api=1`
 * form — a third of the budget for a location update, and it resolves
 * identically on Android, iOS and desktop.
 *
 * Five decimal places is about a metre, which is finer than consumer GPS.
 */
export function shortMapsLink(latitude: number, longitude: number): string {
  return `https://maps.google.com/?q=${latitude.toFixed(5)},${longitude.toFixed(5)}`;
}

/** Trims a name so the rest of the message always fits. */
export function shortenName(name: string, maxLength = 20): string {
  const clean = toGsm7(name).trim();
  if (clean.length <= maxLength) return clean;
  const firstWord = clean.split(' ')[0];
  return firstWord.length <= maxLength ? firstWord : firstWord.slice(0, maxLength);
}

/**
 * Guarantees a message fits one SMS segment.
 *
 * `SmsManager.sendTextMessage` — what the direct-send module calls — cannot send
 * a message that spans segments. It does not split it; it fails, and Android
 * reports the useless `GENERIC_FAILURE`. So anything longer must be shortened
 * before it is handed over, not after.
 *
 * The link is never touched: a truncated URL is worse than no message at all.
 * Everything before it is trimmed instead.
 */
export function enforceSingleSegment(text: string): string {
  if (smsSegments(text) <= 1) return text;

  const limit = isGsm7(text) ? GSM7_SINGLE_LIMIT : UCS2_SINGLE_LIMIT;
  const linkIndex = text.search(/https?:\/\//);

  if (linkIndex === -1) return text.slice(0, limit);

  const link = text.slice(linkIndex);
  const room = limit - link.length;
  if (room <= 0) return link.slice(0, limit);

  return text.slice(0, room).trimEnd() + link;
}
