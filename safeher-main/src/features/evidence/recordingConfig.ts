/**
 * Settings for emergency session recording.
 *
 * Recording runs for the whole emergency rather than a fixed clip, so file size
 * and battery matter more than fidelity. Speech intelligibility is what evidence
 * needs — mono, modest bitrate, and a container Android records natively.
 */

/**
 * Hard ceiling on one recording.
 *
 * An emergency that is never resolved would otherwise record until the phone
 * runs out of storage — and a phone with no free space cannot write the
 * emergency record itself, which matters far more than the audio.
 */
export const MAX_RECORDING_MS = 60 * 60 * 1000;

/** Warn the user before the cap is reached rather than stopping silently. */
export const RECORDING_WARN_AT_MS = MAX_RECORDING_MS - 5 * 60 * 1000;

/** Roughly 360 KB per minute — about 21 MB for a full hour. */
export const RECORDING_OPTIONS = {
  extension: '.m4a',
  sampleRate: 22050,
  numberOfChannels: 1,
  bitRate: 48000,
  android: {
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
  },
  ios: {
    extension: '.m4a',
    outputFormat: 'mpeg4aac',
    audioQuality: 0x20,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 48000,
  },
} as const;

export function formatRecordingLength(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const remainder = total % 60;
  if (minutes < 60) return `${minutes}:${String(remainder).padStart(2, '0')}`;
  const hours = Math.floor(minutes / 60);
  return `${hours}:${String(minutes % 60).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

/** Rough size so the UI can warn before storage becomes a problem. */
export function estimateSizeMb(seconds: number): number {
  return (seconds * RECORDING_OPTIONS.bitRate) / 8 / 1_000_000;
}
