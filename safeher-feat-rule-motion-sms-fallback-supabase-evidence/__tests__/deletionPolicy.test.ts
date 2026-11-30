import { DELETION_DELAY_MS, isDeletable } from '@/features/evidence/deletionPolicy';
import type { EmergencyEvent, EmergencyStatus } from '@/types/emergency';
import { EMPTY_SCORES } from '@/types/emergency';

const NOW = new Date('2026-09-08T12:00:00Z').getTime();

function event(status: EmergencyStatus, resolvedAt: number | null): EmergencyEvent {
  return {
    id: 'e1',
    userId: 'u1',
    createdAt: NOW - 48 * 60 * 60 * 1000,
    status,
    triggerType: 'MANUAL_SOS',
    triggerReasons: [],
    location: null,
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
    resolvedAt,
    synced: true,
  };
}

describe('isDeletable', () => {
  // The threat model: someone holding a stolen unlocked phone must not be able
  // to erase the record of what just happened.
  it('refuses to delete an open emergency', () => {
    expect(isDeletable(event('ACTIVE', null), NOW)).toBe(false);
    expect(isDeletable(event('NOTIFIED', null), NOW)).toBe(false);
  });

  it('refuses to delete an event that was just closed', () => {
    expect(isDeletable(event('RESOLVED', NOW - 1000), NOW)).toBe(false);
  });

  it('refuses right up to the 24-hour boundary', () => {
    expect(isDeletable(event('RESOLVED', NOW - DELETION_DELAY_MS), NOW)).toBe(false);
  });

  it('allows deletion just past the boundary', () => {
    expect(isDeletable(event('RESOLVED', NOW - DELETION_DELAY_MS - 1), NOW)).toBe(true);
  });

  it('treats cancelled events the same as resolved ones', () => {
    expect(isDeletable(event('CANCELLED', NOW - DELETION_DELAY_MS - 1), NOW)).toBe(true);
  });

  it('refuses a closed event with no resolution time recorded', () => {
    expect(isDeletable(event('RESOLVED', null), NOW)).toBe(false);
  });

  it('uses a 24-hour delay', () => {
    expect(DELETION_DELAY_MS).toBe(24 * 60 * 60 * 1000);
  });
});
