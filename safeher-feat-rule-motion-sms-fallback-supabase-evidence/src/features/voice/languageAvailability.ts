import type { VoiceAvailability } from '@/features/voice/types';
import { LANGUAGE_LABELS, type LanguageCode } from '@/types/settings';

/**
 * Whether a chosen voice language can actually be heard on this device.
 *
 * Selecting a language in Settings does not make the phone able to recognise it:
 * Android ships one speech pack per language, and a pack that is not installed
 * simply never matches. Before this, choosing Kannada on a phone without the
 * Kannada pack looked identical to choosing English — the chip lit up, the
 * setting saved, and no distress word in that language was ever detected. That
 * silence is the worst possible failure for a safety app, so it is surfaced at
 * the point of choosing.
 *
 * Pure and dependency-free so the rules can be tested without a device.
 */

export type LanguageStatus =
  /** Recognised, with a pack on the device. */
  | 'ready'
  /** Recognised, but online only — the offline pack is not installed. */
  | 'needsDownload'
  /** Recognised online, and no offline pack exists for this phone at all. */
  | 'onlineOnly'
  /** The recogniser does not list this language at all. */
  | 'unsupported'
  /** The device would not answer. Nothing is claimed either way. */
  | 'unknown';

export interface LanguageAvailability {
  language: LanguageCode;
  status: LanguageStatus;
  /** Null when there is nothing the user needs to do. */
  message: string | null;
  /** Whether asking Android to fetch the pack is worth offering. */
  canDownload: boolean;
}

/** "kn_IN", "kn-in" and "kn-IN" all mean the same thing to us. */
export function normaliseLocale(locale: string): string {
  return locale.trim().toLowerCase().replace(/_/g, '-');
}

/**
 * Whether a language appears in a list of device locales.
 *
 * Devices report locales inconsistently — "kn-IN", "kn_IN", "kn-in", or bare
 * "kn". An exact string comparison silently dropped languages that phones
 * support perfectly well.
 */
export function localeListed(language: LanguageCode, locales: string[]): boolean {
  const normalised = new Set(locales.map(normaliseLocale));
  const tag = normaliseLocale(language);
  return normalised.has(tag) || normalised.has(tag.split('-')[0]);
}

/**
 * Android 13+ can be asked to fetch a speech pack from inside the app. Below
 * that the user has to add the language in Android's own settings, so telling
 * them to tap a button that cannot exist would be worse than saying nothing.
 */
const ANDROID_TIRAMISU = 33;

function canTriggerDownload(availability: VoiceAvailability): boolean {
  const api = availability.androidApiLevel;
  // A null API level means this is not Android, or the version is unreadable.
  return api !== null && api >= ANDROID_TIRAMISU;
}

/** Where to add a language by hand, for devices that cannot be asked directly. */
export const MANUAL_INSTALL_HINT =
  'Android Settings › System › Languages & input › On-device speech recognition.';

export function languageAvailability(
  language: LanguageCode,
  availability: VoiceAvailability | null
): LanguageAvailability {
  const label = LANGUAGE_LABELS[language];

  // No probe yet, or the device refused to list its locales. An empty list
  // means the query failed, not that nothing is supported — claiming a language
  // is missing on that basis would be a false alarm in the other direction.
  if (!availability || availability.supportedLocales.length === 0) {
    return { language, status: 'unknown', message: null, canDownload: false };
  }

  if (!localeListed(language, availability.supportedLocales)) {
    return {
      language,
      status: 'unsupported',
      message:
        `This phone's speech recogniser does not list ${label}, so distress ` +
        `words spoken in ${label} will not be heard. Install the ${label} ` +
        `speech pack to enable it.`,
      canDownload: canTriggerDownload(availability),
    };
  }

  // `installedLocales` is only populated by the on-device recogniser; an empty
  // list means the device did not tell us what is downloaded, not that nothing
  // is. Only a non-empty list that omits this language is evidence of a gap.
  if (
    availability.installedLocales.length > 0 &&
    !localeListed(language, availability.installedLocales)
  ) {
    if (availability.noOfflinePack.includes(language)) {
      return {
        language,
        status: 'onlineOnly',
        message:
          `Google does not offer an offline ${label} speech pack for this phone, ` +
          `so ${label} distress words are only heard while you have mobile data ` +
          `or Wi-Fi. Keep a second language selected for when you have no signal.`,
        canDownload: false,
      };
    }
    return {
      language,
      status: 'needsDownload',
      message:
        `${label} is recognised online only on this phone. Install its speech ` +
        `pack so SafeHer can still hear ${label} with no signal — which is ` +
        `exactly when it matters most.`,
      canDownload: canTriggerDownload(availability),
    };
  }

  return { language, status: 'ready', message: null, canDownload: false };
}

/** The chosen languages that need the user to do something, in choice order. */
export function languagesNeedingAttention(
  languages: LanguageCode[],
  availability: VoiceAvailability | null
): LanguageAvailability[] {
  return languages
    .map((language) => languageAvailability(language, availability))
    .filter(
      (entry) =>
        entry.status === 'unsupported' ||
        entry.status === 'needsDownload' ||
        entry.status === 'onlineOnly'
    );
}

/**
 * Android's SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, as reported by a
 * failed offline-pack download ("…download with error: 12"). It means no
 * offline pack exists for this language on this device — retrying cannot help.
 */
const ERROR_LANGUAGE_NOT_SUPPORTED = 12;

export function isNoOfflinePackError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const code = /error:\s*(\d+)/i.exec(message);
  if (code) return Number(code[1]) === ERROR_LANGUAGE_NOT_SUPPORTED;
  return /language[-_ ]not[-_ ]supported/i.test(message);
}

/**
 * Whether a recognition session in `language` should be forced on-device.
 *
 * Forcing it for a language with no offline pack makes every session in that
 * language fail, so its distress words are never heard at all. On-device is
 * therefore required only when the pack is confirmed installed — otherwise the
 * recogniser is left free to use the network.
 */
export function shouldRequireOnDevice(
  language: LanguageCode,
  availability: VoiceAvailability | null,
  preferOnDevice: boolean
): boolean {
  if (!preferOnDevice || !availability?.onDeviceSupported) return false;
  if (availability.noOfflinePack.includes(language)) return false;
  return localeListed(language, availability.installedLocales);
}
