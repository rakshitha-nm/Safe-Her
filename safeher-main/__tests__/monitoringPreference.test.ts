import { DEFAULT_SETTINGS } from '@/types/settings';

/**
 * The monitoring preference itself lives behind AsyncStorage, which Jest cannot
 * transform — these assert the surrounding contract instead: that resuming is
 * opt-in, and that the settings it depends on have usable defaults.
 */
describe('monitoring resume contract', () => {
  // The rule that matters: absent means off. A safety feature must be switched
  // on deliberately the first time, so the user knows it is running.
  it('has no setting that could switch monitoring on by itself', () => {
    expect(Object.keys(DEFAULT_SETTINGS)).not.toContain('monitoringEnabled');
  });

  // Resume waits for settings, then starts detectors using these values.
  it('ships defaults a silent resume can start with', () => {
    expect(DEFAULT_SETTINGS.voiceLanguages.length).toBeGreaterThan(0);
    expect(DEFAULT_SETTINGS.verificationSeconds).toBeGreaterThan(0);
    expect(typeof DEFAULT_SETTINGS.motionDetectionEnabled).toBe('boolean');
    expect(typeof DEFAULT_SETTINGS.voiceDetectionEnabled).toBe('boolean');
  });
});
