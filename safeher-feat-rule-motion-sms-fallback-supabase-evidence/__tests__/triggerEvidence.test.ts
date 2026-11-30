import { voiceEvidence } from '@/features/emergency/triggerEvidence';
import type { VoicePrediction } from '@/features/voice/types';

const HEARD: VoicePrediction = {
  detected: true,
  score: 0.8,
  keyword: 'ಕಾಪಾಡಿ',
  language: 'kn-IN',
  exact: true,
  transcript: 'ಕಾಪಾಡಿ ಕಾಪಾಡಿ',
};

describe('voiceEvidence', () => {
  it('records the keyword and language for a voice-triggered emergency', () => {
    expect(voiceEvidence('VOICE', HEARD)).toEqual({
      detectedKeyword: 'ಕಾಪಾಡಿ',
      detectedLanguage: 'kn-IN',
    });
  });

  it('records them when voice and motion triggered it together', () => {
    expect(voiceEvidence('MULTIMODAL', HEARD).detectedKeyword).toBe('ಕಾಪಾಡಿ');
  });

  // A word left over from earlier listening must not be attributed to an
  // emergency that voice played no part in.
  it('records nothing for a manual or motion-only emergency', () => {
    expect(voiceEvidence('MANUAL_SOS', HEARD)).toEqual({ detectedKeyword: null, detectedLanguage: null });
    expect(voiceEvidence('MOTION', HEARD)).toEqual({ detectedKeyword: null, detectedLanguage: null });
  });

  it('records nothing when there is no detection to take it from', () => {
    expect(voiceEvidence('VOICE', null).detectedKeyword).toBeNull();
    expect(voiceEvidence('VOICE', { ...HEARD, detected: false }).detectedKeyword).toBeNull();
    expect(voiceEvidence('VOICE', { ...HEARD, keyword: null }).detectedKeyword).toBeNull();
  });

  // The transcript is what was actually said. It is never stored.
  it('never carries the transcript', () => {
    expect(Object.keys(voiceEvidence('VOICE', HEARD))).toEqual([
      'detectedKeyword',
      'detectedLanguage',
    ]);
  });
});
