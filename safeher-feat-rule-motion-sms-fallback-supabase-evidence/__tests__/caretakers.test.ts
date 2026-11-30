import {
  buildCaretakerMessages,
  caretakerPushData,
  isExpoPushToken,
  sendExpoPush,
} from '@/features/caretakers/caretakerPush';
import {
  isLiveForCaretaker,
  lastKnownPosition,
  summariseForCaretaker,
} from '@/features/caretakers/caretakerStatus';
import {
  formatInviteCode,
  generateInviteCode,
  INVITE_ALPHABET,
  INVITE_CODE_PATTERN,
  inviteProblem,
  normaliseInviteCode,
} from '@/features/caretakers/inviteCode';
import { decideRole, parseRole } from '@/features/auth/roles';
import { RECOVERY_WINDOW_MS } from '@/features/emergency/restorePolicy';
import { EMPTY_SCORES, type EmergencyEvent } from '@/types/emergency';

const NOW = 1_800_000_000_000;

function event(over: Partial<EmergencyEvent> = {}): EmergencyEvent {
  return {
    id: 'evt-1',
    userId: 'her',
    createdAt: NOW - 60_000,
    status: 'NOTIFIED',
    triggerType: 'VOICE',
    triggerReasons: ['Heard "help"'],
    location: null,
    locationFailure: null,
    scores: EMPTY_SCORES,
    detectedKeyword: 'help',
    detectedLanguage: 'en-IN',
    predictedAction: null,
    predictedConfidence: null,
    modelVersion: null,
    notifiedContactIds: [],
    evidencePaths: [],
    locationTrack: [],
    resolvedAt: null,
    synced: true,
    ...over,
  };
}

describe('roles', () => {
  it('treats anything but "caretaker" as a user, including legacy accounts', () => {
    expect(parseRole(undefined)).toBe('user');
    expect(parseRole('admin')).toBe('user');
    expect(parseRole('caretaker')).toBe('caretaker');
  });

  it('trusts the profile over everything else', () => {
    expect(decideRole({ profile: { role: 'caretaker' }, expected: null, cached: 'user' })).toEqual({
      kind: 'ok',
      role: 'caretaker',
    });
  });

  it('refuses a sign-in through the wrong door', () => {
    expect(decideRole({ profile: { role: 'user' }, expected: 'caretaker', cached: null })).toEqual({
      kind: 'mismatch',
      actual: 'user',
    });
  });

  it('uses the chosen role while a new profile is still being written', () => {
    expect(decideRole({ profile: null, expected: 'caretaker', cached: null })).toEqual({
      kind: 'ok',
      role: 'caretaker',
    });
  });

  it('falls back to user when nothing is known', () => {
    expect(decideRole({ profile: null, expected: null, cached: null })).toEqual({
      kind: 'ok',
      role: 'user',
    });
  });
});

describe('invite codes', () => {
  it('generates codes the rules accept', () => {
    let i = 0;
    const bytes = [0, 30, 31, 61, 247, 248, 255, 5, 7, 9, 11];
    const code = generateInviteCode(() => bytes[i++ % bytes.length]);
    expect(code).toMatch(INVITE_CODE_PATTERN);
    expect(code).toHaveLength(8);
  });

  it('rejects bytes that would bias the alphabet', () => {
    // 248..255 are above the largest multiple of 31 and must be skipped.
    let i = 0;
    const bytes = [248, 255, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(generateInviteCode(() => bytes[i++])).toBe(INVITE_ALPHABET[0].repeat(8));
  });

  it('accepts what people actually type', () => {
    expect(normaliseInviteCode('abcd-2345')).toBe('ABCD2345');
    expect(normaliseInviteCode(' ABCD 2345 ')).toBe('ABCD2345');
    expect(normaliseInviteCode('ABCD234')).toBeNull();
    expect(normaliseInviteCode('ABCD0345')).toBeNull();
  });

  it('formats as two groups', () => {
    expect(formatInviteCode('ABCD2345')).toBe('ABCD-2345');
  });

  it('explains why an invite cannot be used', () => {
    const live = { ownerUid: 'her', expiresAt: NOW + 1000 };
    expect(inviteProblem(null, 'me', NOW)).toBe('NOT_FOUND');
    expect(inviteProblem(live, 'her', NOW)).toBe('OWN_INVITE');
    expect(inviteProblem({ ...live, usedBy: 'x' }, 'me', NOW)).toBe('USED');
    expect(inviteProblem({ ...live, expiresAt: NOW }, 'me', NOW)).toBe('EXPIRED');
    expect(inviteProblem(live, 'me', NOW)).toBeNull();
  });
});

describe('caretaker status', () => {
  it('shows a recent open emergency as live', () => {
    expect(summariseForCaretaker([event()], NOW).active?.id).toBe('evt-1');
  });

  it('does not show a closed emergency as live', () => {
    expect(isLiveForCaretaker(event({ status: 'RESOLVED' }), NOW)).toBe(false);
    expect(isLiveForCaretaker(event({ status: 'CANCELLED' }), NOW)).toBe(false);
  });

  it('stops calling an abandoned open event live', () => {
    const old = event({ createdAt: NOW - RECOVERY_WINDOW_MS - 1 });
    expect(isLiveForCaretaker(old, NOW)).toBe(false);
  });

  it('keeps a long emergency live while her phone keeps reporting', () => {
    const point = { latitude: 1, longitude: 2, accuracy: 5, capturedAt: NOW - 5000 };
    const long = event({ createdAt: NOW - 2 * RECOVERY_WINDOW_MS, locationTrack: [point] });
    expect(isLiveForCaretaker(long, NOW)).toBe(true);
    expect(lastKnownPosition(long)).toBe(point);
  });

  it('reports the newest event and ignores cancellations in the count', () => {
    const summary = summariseForCaretaker(
      [
        event({ id: 'a', createdAt: NOW - 3e6, status: 'RESOLVED' }),
        event({ id: 'b', createdAt: NOW - 1e6, status: 'CANCELLED' }),
      ],
      NOW
    );
    expect(summary.active).toBeNull();
    expect(summary.latest?.id).toBe('b');
    expect(summary.emergencyCount).toBe(1);
  });
});

describe('caretaker push', () => {
  const token = 'ExponentPushToken[abc123]';

  it('recognises Expo tokens only', () => {
    expect(isExpoPushToken(token)).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[x]')).toBe(true);
    expect(isExpoPushToken('fcm-raw-token')).toBe(false);
    expect(isExpoPushToken(null)).toBe(false);
  });

  it('builds one message per distinct token, routed to the event', () => {
    const messages = buildCaretakerMessages([token, token, null, 'junk'], 'emergency', event(), 'Asha');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      to: token,
      title: '🚨 Asha needs help',
      priority: 'high',
      data: { kind: 'emergency', ownerUid: 'her', eventId: 'evt-1' },
    });
    expect(messages[0].body).toContain('Distress keyword heard');
  });

  it('builds a safe follow-up', () => {
    const [message] = buildCaretakerMessages([token], 'safe', event(), 'Asha');
    expect(message.title).toBe('✅ Asha is safe');
  });

  it('reads back a tapped payload and ignores others', () => {
    const response = {
      notification: { request: { content: { data: { kind: 'emergency', ownerUid: 'her', eventId: 'e' } } } },
    };
    expect(caretakerPushData(response)).toEqual({ kind: 'emergency', ownerUid: 'her', eventId: 'e' });
    expect(
      caretakerPushData({
        notification: { request: { content: { data: { route: '/emergency/active' } } } },
      })
    ).toBeNull();
  });

  it('counts accepted tickets', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ status: 'ok' }, { status: 'error' }] }),
    });
    const messages = buildCaretakerMessages([token, 'ExpoPushToken[y]'], 'emergency', event(), 'A');
    await expect(sendExpoPush(messages, fetchImpl as unknown as typeof fetch)).resolves.toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
