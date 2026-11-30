import {
  estimateSizeMb,
  formatRecordingLength,
  MAX_RECORDING_MS,
  RECORDING_OPTIONS,
  RECORDING_WARN_AT_MS,
} from '@/features/evidence/recordingConfig';
import { DEFAULT_SETTINGS } from '@/types/settings';

describe('recording defaults', () => {
  // An emergency is exactly when a recording is worth having.
  it('records on every confirmed emergency by default', () => {
    expect(DEFAULT_SETTINGS.captureAudioEvidence).toBe(true);
  });
});

describe('recording length cap', () => {
  // An emergency that is never resolved would otherwise record until the phone
  // runs out of storage — and a phone with no space cannot write the emergency
  // record itself, which matters far more than the audio.
  it('caps a single recording at an hour', () => {
    expect(MAX_RECORDING_MS).toBe(60 * 60 * 1000);
  });

  it('warns before the cap rather than stopping without notice', () => {
    expect(RECORDING_WARN_AT_MS).toBeLessThan(MAX_RECORDING_MS);
    expect(MAX_RECORDING_MS - RECORDING_WARN_AT_MS).toBeGreaterThanOrEqual(60_000);
  });

  it('keeps a full-length recording to a size a phone can hold', () => {
    expect(estimateSizeMb(MAX_RECORDING_MS / 1000)).toBeLessThan(30);
  });
});

describe('recording quality', () => {
  // Speech intelligibility is what evidence needs; fidelity costs storage that a
  // session-length recording cannot afford.
  it('is mono at a speech-appropriate bitrate', () => {
    expect(RECORDING_OPTIONS.numberOfChannels).toBe(1);
    expect(RECORDING_OPTIONS.bitRate).toBeLessThanOrEqual(64000);
  });

  it('uses a container Android records natively', () => {
    expect(RECORDING_OPTIONS.android.extension).toBe('.m4a');
    expect(RECORDING_OPTIONS.android.audioEncoder).toBe('aac');
  });
});

describe('formatRecordingLength', () => {
  it('reads as minutes and seconds', () => {
    expect(formatRecordingLength(0)).toBe('0:00');
    expect(formatRecordingLength(9)).toBe('0:09');
    expect(formatRecordingLength(65)).toBe('1:05');
    expect(formatRecordingLength(600)).toBe('10:00');
  });

  it('adds hours past sixty minutes', () => {
    expect(formatRecordingLength(3600)).toBe('1:00:00');
    expect(formatRecordingLength(3725)).toBe('1:02:05');
  });

  it('never shows a negative or fractional length', () => {
    expect(formatRecordingLength(-5)).toBe('0:00');
    expect(formatRecordingLength(12.9)).toBe('0:12');
  });
});
