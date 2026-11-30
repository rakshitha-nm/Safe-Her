import { mergeWithDefaults } from '@/features/settings/settingsPolicy';
import { AUTO_SEND_DELAY_OPTIONS, DEFAULT_SETTINGS } from '@/types/settings';

describe('mergeWithDefaults', () => {
  it('returns the defaults for a missing document', () => {
    expect(mergeWithDefaults(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('returns the defaults for an empty document', () => {
    expect(mergeWithDefaults({})).toEqual(DEFAULT_SETTINGS);
  });

  // A settings document written by an older build is missing keys added since.
  it('fills in keys an older document does not have', () => {
    const old = { motionDetectionEnabled: false, verificationSeconds: 30 };
    const merged = mergeWithDefaults(old);
    expect(merged.motionDetectionEnabled).toBe(false);
    expect(merged.verificationSeconds).toBe(30);
    expect(merged.captureAudioEvidence).toBe(DEFAULT_SETTINGS.captureAudioEvidence);
    expect(merged.voiceLanguages).toEqual(DEFAULT_SETTINGS.voiceLanguages);
  });

  it('ignores keys it does not recognise', () => {
    const merged = mergeWithDefaults({ somethingFromTheFuture: 42 });
    expect(merged).toEqual(DEFAULT_SETTINGS);
    expect('somethingFromTheFuture' in merged).toBe(false);
  });

  // A boolean that reads back as undefined would be indistinguishable from
  // "off" — which for a safety toggle is the dangerous direction to fail.
  it('falls back rather than yielding undefined for a corrupt boolean', () => {
    const merged = mergeWithDefaults({
      motionDetectionEnabled: 'yes',
      voiceDetectionEnabled: null,
      captureAudioEvidence: 1,
    });
    expect(merged.motionDetectionEnabled).toBe(DEFAULT_SETTINGS.motionDetectionEnabled);
    expect(merged.voiceDetectionEnabled).toBe(DEFAULT_SETTINGS.voiceDetectionEnabled);
    expect(merged.captureAudioEvidence).toBe(DEFAULT_SETTINGS.captureAudioEvidence);
  });

  describe('verificationSeconds', () => {
    it('accepts every offered option', () => {
      for (const seconds of [15, 20, 30, 45, 60]) {
        expect(mergeWithDefaults({ verificationSeconds: seconds }).verificationSeconds).toBe(seconds);
      }
    });

    it('falls back for values outside the offered set', () => {
      for (const seconds of [0, 5, 14, 25, 61, 3600, -30, NaN]) {
        expect(mergeWithDefaults({ verificationSeconds: seconds }).verificationSeconds).toBe(
          DEFAULT_SETTINGS.verificationSeconds
        );
      }
    });

    it('falls back for a non-numeric value', () => {
      expect(mergeWithDefaults({ verificationSeconds: '30' }).verificationSeconds).toBe(
        DEFAULT_SETTINGS.verificationSeconds
      );
    });
  });

  describe('voiceLanguages', () => {
    it('keeps only recognised language codes', () => {
      const merged = mergeWithDefaults({ voiceLanguages: ['en-IN', 'fr-FR', 'kn-IN'] });
      expect(merged.voiceLanguages).toEqual(['en-IN', 'kn-IN']);
    });

    // Voice detection with no language would look enabled but never fire.
    it('never yields an empty language list', () => {
      for (const value of [[], ['fr-FR'], 'en-IN', null, 42]) {
        expect(mergeWithDefaults({ voiceLanguages: value }).voiceLanguages.length).toBeGreaterThan(0);
      }
    });

    it('accepts all three supported languages', () => {
      const merged = mergeWithDefaults({ voiceLanguages: ['en-IN', 'hi-IN', 'kn-IN'] });
      expect(merged.voiceLanguages).toEqual(['en-IN', 'hi-IN', 'kn-IN']);
    });
  });

  describe('updatedAt', () => {
    it('reads a Firestore Timestamp', () => {
      expect(mergeWithDefaults({ updatedAt: { toMillis: () => 12345 } }).updatedAt).toBe(12345);
    });

    it('reads a plain number', () => {
      expect(mergeWithDefaults({ updatedAt: 999 }).updatedAt).toBe(999);
    });

    // Firestore returns null for a serverTimestamp until the write lands.
    it('yields 0 for a pending server timestamp', () => {
      expect(mergeWithDefaults({ updatedAt: null }).updatedAt).toBe(0);
    });
  });

  describe('autoSendSms', () => {
    // Changed deliberately on 8 Sep 2026: the user asked for messages to go out
    // without interaction. The safety net moved from "off by default" to the
    // cancellable send delay below.
    it('defaults to on', () => {
      expect(DEFAULT_SETTINGS.autoSendSms).toBe(true);
      expect(mergeWithDefaults({}).autoSendSms).toBe(true);
      expect(mergeWithDefaults(undefined).autoSendSms).toBe(true);
    });

    // Sending SMS costs money and cannot be undone, so a corrupt or missing
    // value must never resolve to "on".
    it('falls back to the default for any non-boolean value', () => {
      for (const value of ['true', 1, 'yes', {}, [], null, undefined]) {
        expect(mergeWithDefaults({ autoSendSms: value }).autoSendSms).toBe(
          DEFAULT_SETTINGS.autoSendSms
        );
      }
    });

    it('honours an explicit true', () => {
      expect(mergeWithDefaults({ autoSendSms: true }).autoSendSms).toBe(true);
    });
  });
  describe('autoSendDelaySeconds', () => {
    // This value is the only thing standing between an accidental SOS and an
    // irreversible text to every contact, so a corrupt one must never widen it
    // to zero or stretch it to something that never fires.
    it('rejects values outside the offered options', () => {
      for (const value of [-5, 1, 7, 999, '5', null, undefined, {}]) {
        expect(mergeWithDefaults({ autoSendDelaySeconds: value }).autoSendDelaySeconds).toBe(
          DEFAULT_SETTINGS.autoSendDelaySeconds
        );
      }
    });

    it('accepts every offered option, including instant', () => {
      for (const value of AUTO_SEND_DELAY_OPTIONS) {
        expect(mergeWithDefaults({ autoSendDelaySeconds: value }).autoSendDelaySeconds).toBe(value);
      }
    });

    it('defaults to a short but non-zero delay', () => {
      expect(DEFAULT_SETTINGS.autoSendDelaySeconds).toBeGreaterThan(0);
      expect(DEFAULT_SETTINGS.autoSendDelaySeconds).toBeLessThanOrEqual(15);
    });
  });
});
