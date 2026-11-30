/** Voice detection locales. Android locale tags, used directly by the recogniser. */
export type LanguageCode = 'en-IN' | 'hi-IN' | 'kn-IN';

export const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  'en-IN': 'English',
  'hi-IN': 'हिन्दी (Hindi)',
  'kn-IN': 'ಕನ್ನಡ (Kannada)',
};

/**
 * Firestore: users/{uid}/settings/preferences
 *
 * Note what is absent: there is no toggle for manual SOS. It must work whatever
 * else is switched off, so it is not representable as a setting.
 */
export interface SafetySettings {
  motionDetectionEnabled: boolean;
  voiceDetectionEnabled: boolean;
  /** Countdown before an automatic emergency is confirmed. */
  verificationSeconds: number;
  voiceLanguages: LanguageCode[];
  /** Include coordinates in alerts. Disabling still records location locally. */
  shareLocationWithContacts: boolean;
  /**
   * Record audio for the duration of a confirmed emergency.
   *
   * On by default: an emergency is exactly when a recording is worth having, and
   * it starts only after confirmation — never during monitoring or the
   * verification countdown. The clip stays on the device.
   */
  captureAudioEvidence: boolean;
  /**
   * Text trusted contacts automatically when an emergency is confirmed, without
   * opening the messaging app.
   *
   * Requires the SEND_SMS permission and a build containing the SMS module.
   * When either is missing the app falls back to the composer rather than
   * silently doing nothing.
   */
  autoSendSms: boolean;
  /**
   * Seconds between an emergency being confirmed and the messages going out.
   *
   * Exists because an SMS cannot be recalled and costs money. Manual SOS has no
   * verification countdown — one press is the whole confirmation — so without a
   * brief window an accidental press would text everyone irreversibly. Set to 0
   * to send the instant an emergency is confirmed.
   */
  autoSendDelaySeconds: number;
  /**
   * How often to text contacts a fresh location while an emergency is running.
   *
   * Defaults to 10 s, matching the capture interval, so contacts follow the
   * person in near real time. Each message costs an SMS and buzzes the
   * recipient's phone — roughly six per minute per contact — so slower options
   * and Off are offered for anyone who would rather not. 0 sends the first alert
   * and no follow-ups.
   */
  locationUpdateSeconds: number;
  updatedAt: number;
}

export const VERIFICATION_SECONDS_OPTIONS = [15, 20, 30, 45, 60] as const;

/** 0 means send immediately on confirmation. */
export const AUTO_SEND_DELAY_OPTIONS = [0, 5, 10, 15] as const;

/** 0 = no follow-up messages. */
export const LOCATION_UPDATE_OPTIONS = [0, 10, 30, 60, 120] as const;

export const DEFAULT_SETTINGS: SafetySettings = {
  motionDetectionEnabled: true,
  voiceDetectionEnabled: true,
  verificationSeconds: 20,
  voiceLanguages: ['en-IN'],
  shareLocationWithContacts: true,
  captureAudioEvidence: true,
  autoSendSms: true,
  autoSendDelaySeconds: 5,
  locationUpdateSeconds: 10,
  updatedAt: 0,
};
