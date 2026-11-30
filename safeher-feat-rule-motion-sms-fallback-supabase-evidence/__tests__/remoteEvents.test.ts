import {
  eventsToRestore,
  fromFirestoreEvent,
} from '@/features/emergency/remoteEvents';
import { RECOVERY_WINDOW_MS } from '@/features/emergency/restorePolicy';
import type { EmergencyEvent } from '@/types/emergency';

const UID = 'user-1';
const NOW = 1_800_000_000_000;

/** A document as syncEvent writes it. */
function remoteDoc(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'evt-1',
    userId: UID,
    createdAt: NOW - 3 * 60 * 60 * 1000,
    status: 'RESOLVED',
    triggerType: 'VOICE',
    triggerReasons: ['Heard "help"'],
    latitude: 12.9716,
    longitude: 77.5946,
    locationAccuracy: 14,
    locationCapturedAt: NOW - 3 * 60 * 60 * 1000 + 4000,
    locationFailure: null,
    motionScore: null,
    voiceScore: 0.8,
    threatScore: 0.7,
    detectedKeyword: 'help',
    detectedLanguage: 'en-IN',
    predictedAction: null,
    predictedConfidence: null,
    modelVersion: null,
    notifiedContactIds: ['c1', 'c2'],
    evidencePaths: ['file:///data/old-install/evidence/evt-1/audio-1.m4a'],
    locationTrack: [
      { latitude: 12.9716, longitude: 77.5946, accuracy: 14, capturedAt: NOW - 10_000_000 },
    ],
    resolvedAt: NOW - 2 * 60 * 60 * 1000,
    // A server timestamp comes back as an object; it must simply be ignored.
    syncedAt: { seconds: 1, nanoseconds: 0 },
    ...over,
  };
}

function event(over: Partial<EmergencyEvent> = {}): EmergencyEvent {
  const parsed = fromFirestoreEvent('evt-1', remoteDoc(), UID);
  if (!parsed) throw new Error('fixture did not parse');
  return { ...parsed, ...over };
}

describe('fromFirestoreEvent', () => {
  it('rebuilds everything syncEvent uploads', () => {
    const result = fromFirestoreEvent('evt-1', remoteDoc(), UID);
    expect(result).toMatchObject({
      id: 'evt-1',
      userId: UID,
      status: 'RESOLVED',
      triggerType: 'VOICE',
      triggerReasons: ['Heard "help"'],
      location: { latitude: 12.9716, longitude: 77.5946, accuracy: 14 },
      scores: { motion: null, voice: 0.8, threat: 0.7 },
      detectedKeyword: 'help',
      detectedLanguage: 'en-IN',
      notifiedContactIds: ['c1', 'c2'],
      evidencePaths: ['file:///data/old-install/evidence/evt-1/audio-1.m4a'],
    });
    expect(result?.locationTrack).toHaveLength(1);
    expect(result?.location?.capturedAt).toBe(NOW - 3 * 60 * 60 * 1000 + 4000);
  });

  // It came from the account, so the outbox must not push it straight back.
  it('marks a restored event as already synced', () => {
    expect(fromFirestoreEvent('evt-1', remoteDoc(), UID)?.synced).toBe(true);
  });

  describe('documents written by older builds', () => {
    it('falls back to the newest track point for when the fix was taken', () => {
      const result = fromFirestoreEvent('evt-1', remoteDoc({ locationCapturedAt: undefined }), UID);
      expect(result?.location?.capturedAt).toBe(NOW - 10_000_000);
    });

    it('falls back to the start time when there is no track either', () => {
      const result = fromFirestoreEvent(
        'evt-1',
        remoteDoc({ locationCapturedAt: undefined, locationTrack: undefined }),
        UID
      );
      expect(result?.location?.capturedAt).toBe(remoteDoc().createdAt);
    });

    it('treats missing optional fields as not recorded', () => {
      const result = fromFirestoreEvent(
        'evt-1',
        {
          userId: UID,
          createdAt: NOW,
          status: 'RESOLVED',
          triggerType: 'MANUAL_SOS',
        },
        UID
      );
      expect(result).toMatchObject({
        location: null,
        locationFailure: null,
        triggerReasons: [],
        notifiedContactIds: [],
        evidencePaths: [],
        locationTrack: [],
        detectedKeyword: null,
        resolvedAt: null,
      });
    });
  });

  it('has no location when either coordinate is missing', () => {
    expect(fromFirestoreEvent('evt-1', remoteDoc({ longitude: null }), UID)?.location).toBeNull();
  });

  it('drops malformed values instead of failing the whole event', () => {
    const result = fromFirestoreEvent(
      'evt-1',
      remoteDoc({
        voiceScore: 'high',
        notifiedContactIds: ['c1', 42, null],
        locationFailure: 'ON_FIRE',
        locationTrack: [
          { latitude: 1, longitude: 2, accuracy: null, capturedAt: 3 },
          { latitude: 'x', longitude: 2, capturedAt: 4 },
          'not a point',
        ],
      }),
      UID
    );
    expect(result?.scores.voice).toBeNull();
    expect(result?.notifiedContactIds).toEqual(['c1']);
    expect(result?.locationFailure).toBeNull();
    expect(result?.locationTrack).toEqual([
      { latitude: 1, longitude: 2, accuracy: null, capturedAt: 3 },
    ]);
  });

  it('rejects a document missing what makes it an emergency', () => {
    expect(fromFirestoreEvent('evt-1', remoteDoc({ createdAt: undefined }), UID)).toBeNull();
    expect(fromFirestoreEvent('evt-1', remoteDoc({ status: 'UNKNOWN' }), UID)).toBeNull();
    expect(fromFirestoreEvent('evt-1', remoteDoc({ triggerType: 'AUTOMATIC' }), UID)).toBeNull();
  });

  it('rejects a document that claims another owner', () => {
    expect(fromFirestoreEvent('evt-1', remoteDoc({ userId: 'someone-else' }), UID)).toBeNull();
  });
});

describe('eventsToRestore', () => {
  it('restores events that are not on the device', () => {
    const remote = [event({ id: 'a' }), event({ id: 'b' })];
    expect(eventsToRestore(remote, new Set(), NOW).map((e) => e.id)).toEqual(['a', 'b']);
  });

  // The local copy may hold a change still waiting to upload; overwriting it
  // with the account's older copy would lose that change.
  it('never overwrites an event already on the device', () => {
    const remote = [event({ id: 'a' }), event({ id: 'b' })];
    expect(eventsToRestore(remote, new Set(['a']), NOW).map((e) => e.id)).toEqual(['b']);
  });

  // Adopting a live emergency from another phone would start recording here.
  it('skips an emergency that is still open and recent', () => {
    const live = event({ id: 'live', status: 'ACTIVE', createdAt: NOW - 60_000, resolvedAt: null });
    const notified = event({ id: 'notified', status: 'NOTIFIED', createdAt: NOW - 60_000, resolvedAt: null });
    expect(eventsToRestore([live, notified], new Set(), NOW)).toEqual([]);
  });

  it('restores an open event older than the recovery window, to be closed as abandoned', () => {
    const stale = event({
      id: 'stale',
      status: 'ACTIVE',
      createdAt: NOW - RECOVERY_WINDOW_MS - 1,
      resolvedAt: null,
    });
    expect(eventsToRestore([stale], new Set(), NOW).map((e) => e.id)).toEqual(['stale']);
  });

  it('restores a recent event once it has been closed', () => {
    const closed = event({ id: 'closed', status: 'RESOLVED', createdAt: NOW - 60_000 });
    expect(eventsToRestore([closed], new Set(), NOW).map((e) => e.id)).toEqual(['closed']);
  });
});
