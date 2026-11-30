import {
  AUTO_SEND_DELAY_OPTIONS,
  LOCATION_UPDATE_OPTIONS,
  DEFAULT_SETTINGS,
  VERIFICATION_SECONDS_OPTIONS,
  type LanguageCode,
  type SafetySettings,
} from '@/types/settings';

/**
 * Settings normalisation, kept free of Firebase imports so it can be tested
 * directly. This is the forward/backward compatibility layer.
 */

const VALID_LANGUAGES: LanguageCode[] = ['en-IN', 'hi-IN', 'kn-IN'];

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function toMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value) {
    return (value as { toMillis(): number }).toMillis();
  }
  return typeof value === 'number' ? value : 0;
}

/**
 * Merges a stored document over the defaults, field by field.
 *
 * A document written by an older build is missing keys added since, and one
 * written by a newer build may carry keys this build does not know. Reading
 * field by field means neither case can produce an `undefined` setting at
 * runtime — which for a safety toggle would be indistinguishable from "off".
 */
export function mergeWithDefaults(data: Record<string, unknown> | undefined): SafetySettings {
  if (!data) return { ...DEFAULT_SETTINGS };

  const languages = Array.isArray(data.voiceLanguages)
    ? (data.voiceLanguages as unknown[]).filter((l): l is LanguageCode =>
        VALID_LANGUAGES.includes(l as LanguageCode)
      )
    : [];

  const seconds = typeof data.verificationSeconds === 'number' ? data.verificationSeconds : NaN;

  return {
    motionDetectionEnabled: boolOr(
      data.motionDetectionEnabled,
      DEFAULT_SETTINGS.motionDetectionEnabled
    ),
    voiceDetectionEnabled: boolOr(
      data.voiceDetectionEnabled,
      DEFAULT_SETTINGS.voiceDetectionEnabled
    ),
    // An out-of-range countdown falls back rather than being clamped: a stored
    // value of 3600 is corruption, not a preference for a one-hour countdown.
    verificationSeconds: (VERIFICATION_SECONDS_OPTIONS as readonly number[]).includes(seconds)
      ? seconds
      : DEFAULT_SETTINGS.verificationSeconds,
    // Never leave the language list empty — voice detection with no language
    // configured would appear enabled but could never fire.
    voiceLanguages: languages.length > 0 ? languages : DEFAULT_SETTINGS.voiceLanguages,
    shareLocationWithContacts: boolOr(
      data.shareLocationWithContacts,
      DEFAULT_SETTINGS.shareLocationWithContacts
    ),
    captureAudioEvidence: boolOr(
      data.captureAudioEvidence,
      DEFAULT_SETTINGS.captureAudioEvidence
    ),
    // Defaults to off. A corrupt value must never silently enable automatic
    // texting — that is the failure direction that costs money and cannot be
    // undone.
    autoSendSms: boolOr(data.autoSendSms, DEFAULT_SETTINGS.autoSendSms),
    autoSendDelaySeconds: (AUTO_SEND_DELAY_OPTIONS as readonly number[]).includes(
      typeof data.autoSendDelaySeconds === 'number' ? data.autoSendDelaySeconds : NaN
    )
      ? (data.autoSendDelaySeconds as number)
      : DEFAULT_SETTINGS.autoSendDelaySeconds,
    locationUpdateSeconds: (LOCATION_UPDATE_OPTIONS as readonly number[]).includes(
      typeof data.locationUpdateSeconds === 'number' ? data.locationUpdateSeconds : NaN
    )
      ? (data.locationUpdateSeconds as number)
      : DEFAULT_SETTINGS.locationUpdateSeconds,
    updatedAt: toMillis(data.updatedAt),
  };
}
