import {
  composeAlertMessage,
  composeLocationUpdate,
  distanceBetween,
  SIGNIFICANT_MOVE_M,
} from '@/features/notifications/alertMessage';
import {
  enforceSingleSegment,
  GSM7_SINGLE_LIMIT,
  isGsm7,
  shortMapsLink,
  shortenName,
  smsSegments,
  toGsm7,
  UCS2_SINGLE_LIMIT,
} from '@/features/notifications/smsFormat';
import { EMPTY_SCORES, type EmergencyEvent } from '@/types/emergency';

const BASE: EmergencyEvent = {
  id: 'evt-1',
  userId: 'u1',
  createdAt: new Date('2026-09-10T14:30:00Z').getTime(),
  status: 'ACTIVE',
  triggerType: 'MANUAL_SOS',
  triggerReasons: [],
  location: { latitude: 12.9716, longitude: 77.5946, accuracy: 18, capturedAt: 0 },
  locationFailure: null,
  scores: EMPTY_SCORES,
  detectedKeyword: null,
  detectedLanguage: null,
  predictedAction: null,
  predictedConfidence: null,
  modelVersion: null,
  notifiedContactIds: [],
  evidencePaths: [],
  locationTrack: [],
  resolvedAt: null,
  synced: false,
};

describe('GSM-7 encoding', () => {
  // The trap this module exists for: one stray character switches the whole
  // message to UCS-2, where the limit drops from 160 to 70. It still sends —
  // it just silently costs two or three segments and arrives split.
  it('detects characters that force UCS-2', () => {
    expect(isGsm7('Asha needs help')).toBe(true);
    expect(isGsm7('Asha — needs help')).toBe(false);
    expect(isGsm7('accurate to ±12m')).toBe(false);
    expect(isGsm7('बचाओ')).toBe(false);
  });

  it('substitutes typographic characters for GSM-7 equivalents', () => {
    expect(isGsm7(toGsm7('Asha — needs help ±12m'))).toBe(true);
    expect(toGsm7('don’t')).toBe("don't");
  });

  // Losing a person's name to save an SMS would be the wrong trade.
  it('keeps a name it cannot transliterate, even at the cost of segments', () => {
    expect(toGsm7('आशा')).toBe('आशा');
  });

  it('counts segments at the right limit for each encoding', () => {
    expect(smsSegments('a'.repeat(GSM7_SINGLE_LIMIT))).toBe(1);
    expect(smsSegments('a'.repeat(GSM7_SINGLE_LIMIT + 1))).toBe(2);
    expect(smsSegments('आ'.repeat(UCS2_SINGLE_LIMIT))).toBe(1);
    expect(smsSegments('आ'.repeat(UCS2_SINGLE_LIMIT + 1))).toBe(2);
  });

  it('charges extended characters double, as the standard does', () => {
    expect(smsSegments('{'.repeat(81))).toBe(2);
  });
});

describe('shortMapsLink', () => {
  it('is short enough to leave room for the message', () => {
    expect(shortMapsLink(12.9716, 77.5946).length).toBeLessThan(45);
  });

  it('stays inside GSM-7', () => {
    expect(isGsm7(shortMapsLink(-33.86882, 151.20929))).toBe(true);
  });

  it('keeps metre-level precision', () => {
    expect(shortMapsLink(12.97160123, 77.59460987)).toContain('12.97160,77.59461');
  });
});

describe('composeAlertMessage', () => {
  it('fits in a single SMS', () => {
    expect(smsSegments(composeAlertMessage(BASE, 'Asha Rao'))).toBe(1);
  });

  it('names the person and where they are', () => {
    const message = composeAlertMessage(BASE, 'Asha Rao');
    expect(message).toContain('Asha');
    expect(message).toContain('needs help');
    expect(message).toContain('maps.google.com');
  });

  // The bug this fixes: Android's toLocaleTimeString inserts U+202F before
  // AM/PM. That single invisible character forced UCS-2, halving the limit to
  // 70, pushing this message to two segments — and sendTextMessage cannot send
  // a multi-segment message, so the very first alert always failed while every
  // later one succeeded.
  it('carries no timestamp, which is what broke the first message', () => {
    const message = composeAlertMessage(BASE, 'Asha Rao');
    expect(message).not.toMatch(/\d{1,2}:\d{2}/);
    expect(isGsm7(message)).toBe(true);
    expect(smsSegments(message)).toBe(1);
  });

  it('has the same shape as the updates that follow it', () => {
    expect(composeAlertMessage(BASE, 'Asha Rao')).toMatch(/^Asha Rao needs help\. Loc 1: http/);
  });

  it('says why location is missing rather than staying silent', () => {
    expect(composeAlertMessage({ ...BASE, location: null, locationFailure: 'PERMISSION_DENIED' }, 'Asha'))
      .toContain('no permission');
    expect(composeAlertMessage({ ...BASE, location: null, locationFailure: 'DISABLED' }, 'Asha'))
      .toContain('switched off');
  });

  // A contact needs who, that they need help, and where — not the internals.
  it('never leaks model internals', () => {
    const message = composeAlertMessage(
      { ...BASE, scores: { motion: 0.82, voice: 0.91, threat: 0.86 }, detectedKeyword: 'bachao' },
      'Asha'
    );
    expect(message).not.toContain('0.8');
    expect(message).not.toContain('bachao');
  });
});

describe('composeLocationUpdate', () => {
  it('fits in a single SMS at every update number', () => {
    for (const n of [1, 9, 50, 999]) {
      expect(smsSegments(composeLocationUpdate(BASE, 'Asha Rao', n, 120))).toBe(1);
    }
  });

  // The numbering the contact actually sees: the first alert is Loc 1, so the
  // first follow-up must be Loc 2 — not a second Loc 1.
  it('continues the numbering from the first alert', () => {
    expect(composeAlertMessage(BASE, 'Asha')).toContain('Loc 1');
    expect(composeLocationUpdate(BASE, 'Asha', 1, 0)).toContain('Loc 2');
    expect(composeLocationUpdate(BASE, 'Asha', 2, 0)).toContain('Loc 3');
  });

  it('distinguishes a stationary person from a stale message', () => {
    expect(composeLocationUpdate(BASE, 'Asha', 3, SIGNIFICANT_MOVE_M - 1)).toContain('same spot');
    expect(composeLocationUpdate(BASE, 'Asha', 3, 120)).toContain('+120m');
  });

  it('says so plainly when there is no fix', () => {
    expect(composeLocationUpdate({ ...BASE, location: null }, 'Asha', 4)).toContain('no GPS fix');
  });

  it('stays within one segment even with a long name', () => {
    const message = composeLocationUpdate(BASE, 'Priyadarshini Venkataraman', 12, 250);
    expect(smsSegments(message)).toBe(1);
  });
});

describe('shortenName', () => {
  it('leaves a normal name alone', () => {
    expect(shortenName('Asha Rao')).toBe('Asha Rao');
  });

  it('falls back to the first name when the full one is too long', () => {
    expect(shortenName('Priyadarshini Venkataraman')).toBe('Priyadarshini');
  });

  it('truncates a single very long name', () => {
    expect(shortenName('a'.repeat(40)).length).toBe(20);
  });
});

describe('distanceBetween', () => {
  it('is zero for the same point', () => {
    expect(distanceBetween({ latitude: 12.97, longitude: 77.59 }, { latitude: 12.97, longitude: 77.59 })).toBe(0);
  });

  it('measures a degree of latitude at roughly 111 km', () => {
    const metres = distanceBetween({ latitude: 12, longitude: 77 }, { latitude: 13, longitude: 77 });
    expect(metres).toBeGreaterThan(110_000);
    expect(metres).toBeLessThan(112_000);
  });
});

describe('invisible whitespace', () => {
  // Narrow no-break space is what Android puts before AM/PM. It is invisible in
  // a log, absent from GSM-7, and halves the message budget on its own.
  it('replaces every non-GSM-7 space with a plain one', () => {
    for (const space of ['\u00A0', '\u2009', '\u202F', '\u200A', '\u3000', '\uFEFF']) {
      const text = `08:00${space}PM`;
      expect(isGsm7(text)).toBe(false);
      expect(isGsm7(toGsm7(text))).toBe(true);
      expect(toGsm7(text)).toBe('08:00 PM');
    }
  });

  it('would have made the old first message two segments', () => {
    const withNarrowSpace =
      'SafeHer: Asha Rao needs help. 08:00\u202FPM. Loc 1: https://maps.google.com/?q=12.97160,77.59460';
    expect(smsSegments(withNarrowSpace)).toBeGreaterThan(1);
    // And why that mattered: sendTextMessage cannot send more than one.
    expect(smsSegments(toGsm7(withNarrowSpace))).toBe(1);
  });
});

describe('enforceSingleSegment', () => {
  const link = 'https://maps.google.com/?q=12.97160,77.59460';

  it('leaves a message that already fits alone', () => {
    const message = `Asha needs help. Loc 2: ${link}`;
    expect(enforceSingleSegment(message)).toBe(message);
  });

  // A truncated URL is worse than no message, so the text is trimmed instead.
  it('never truncates the link', () => {
    const trimmed = enforceSingleSegment(`${'x'.repeat(200)} ${link}`);
    expect(trimmed).toContain(link);
    expect(smsSegments(trimmed)).toBe(1);
  });

  it('brings an over-long UCS-2 message back to one segment', () => {
    const trimmed = enforceSingleSegment(`${'आ'.repeat(100)} ${link}`);
    expect(smsSegments(trimmed)).toBe(1);
  });
});
