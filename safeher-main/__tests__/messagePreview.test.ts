import {
  composeAlertMessage,
  composeLocationUpdate,
} from '@/features/notifications/alertMessage';
import { isGsm7, smsSegments } from '@/features/notifications/smsFormat';
import { EMPTY_SCORES, type EmergencyEvent } from '@/types/emergency';

const EVENT: EmergencyEvent = {
  id: 'e1', userId: 'u1', createdAt: new Date('2026-09-10T14:30:00Z').getTime(),
  status: 'ACTIVE', triggerType: 'VOICE', triggerReasons: [],
  location: { latitude: 12.9716, longitude: 77.5946, accuracy: 18, capturedAt: 0 },
  locationFailure: null, scores: EMPTY_SCORES, detectedKeyword: null, detectedLanguage: null,
  predictedAction: null, predictedConfidence: null, modelVersion: null,
  notifiedContactIds: [], evidencePaths: [], locationTrack: [], resolvedAt: null, synced: false,
};

/**
 * Prints the exact texts a contact receives, with their real SMS cost.
 * Run with `npx jest messagePreview --verbose` before a demo.
 */
describe('what a contact actually receives', () => {
  it('is one SMS per message across a whole emergency', () => {
    const messages = [
      composeAlertMessage(EVENT, 'Asha Rao'),
      composeLocationUpdate(EVENT, 'Asha Rao', 1, 0),
      composeLocationUpdate(EVENT, 'Asha Rao', 2, 145),
      composeLocationUpdate(EVENT, 'Asha Rao', 3, 12),
    ];

    for (const message of messages) {
      console.log(
        `\n  [${String(message.length).padStart(3)} chars | ${smsSegments(message)} SMS | GSM-7 ${isGsm7(message) ? 'yes' : 'NO'}]\n  ${message}`
      );
      expect(smsSegments(message)).toBe(1);
      expect(isGsm7(message)).toBe(true);
    }
  });
});
