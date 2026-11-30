import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { allKeywordsFor, keywordSetsFor, matchKeywords } from '@/features/voice/keywords';
import {
  isNoOfflinePackError,
  localeListed,
  shouldRequireOnDevice,
} from '@/features/voice/languageAvailability';
import { voiceScore } from '@/features/voice/scoring';
import type {
  LanguagePackResult,
  VoiceAvailability,
  VoiceConfig,
  VoiceModel,
  VoicePrediction,
} from '@/features/voice/types';
import type { LanguageCode } from '@/types/settings';
import { logger } from '@/utils/logger';

const SCOPE = 'voiceModel';

/**
 * The speech recogniser is loaded lazily, and only after checking that its
 * native module is actually present.
 *
 * `expo-speech-recognition` calls `requireNativeModule()` at module scope, which
 * **throws** when the native side is missing — as it is in Expo Go, or in any
 * build made before the config plugin was added. A `try/catch` does contain the
 * throw, but React Native still surfaces it in LogBox as a red error, which
 * looks like a crash to anyone testing the app.
 *
 * `requireOptionalNativeModule` returns null instead of throwing, so asking it
 * first means the unsupported case produces no error at all — just a detector
 * that reports itself unavailable.
 */
type SpeechModule = typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;

/** Matches the name the library registers with `requireNativeModule`. */
const NATIVE_MODULE_NAME = 'ExpoSpeechRecognition';

let cachedModule: SpeechModule | null | undefined;

export function speechNativeModulePresent(): boolean {
  return requireOptionalNativeModule(NATIVE_MODULE_NAME) !== null;
}

function getSpeechModule(): SpeechModule | null {
  if (cachedModule !== undefined) return cachedModule;

  if (!speechNativeModulePresent()) {
    logger.info(SCOPE, `Native module ${NATIVE_MODULE_NAME} is not in this build`);
    cachedModule = null;
    return cachedModule;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedModule = require('expo-speech-recognition').ExpoSpeechRecognitionModule as SpeechModule;
  } catch (error) {
    logger.warn(SCOPE, 'Speech recognition module present but failed to load', error);
    cachedModule = null;
  }
  return cachedModule;
}

const NEEDS_DEV_BUILD =
  'Voice detection is not available in this build.\n\nIt needs a development build — Expo Go cannot load its speech recogniser. If you are already running a development build, rebuild it: the expo-speech-recognition plugin was added after that build was made.';

/** Android 13. Below this, continuous and on-device recognition are unavailable. */
const ANDROID_TIRAMISU = 33;

/** How long to wait before restarting a recogniser that ended on its own. */
const RESTART_DELAY_MS = 400;

/**
 * How long each language gets before the recogniser is restarted on the next one.
 *
 * Only used when the device cannot switch languages by itself. Rotation used to
 * be driven by the `end` event, which never fires in continuous mode — so on
 * Android 13+ the recogniser stayed on the first language forever and every
 * other language silently never worked.
 */
const LANGUAGE_ROTATION_MS = 7000;

/**
 * Android's on-device recogniser.
 *
 * Only this package reports which speech packs are actually *downloaded*; the
 * default query reports everything the recogniser knows about, installed or
 * not. Asking it is what lets Settings tell "Kannada works" apart from "Kannada
 * would work if you downloaded it" — which look identical from the default
 * query, and which used to be the difference between voice detection working
 * and silently never firing.
 */
const ON_DEVICE_RECOGNITION_PACKAGE = 'com.google.android.as';

/** Give up after this many consecutive failures rather than looping forever. */
const MAX_CONSECUTIVE_ERRORS = 5;

/**
 * Distress keyword detection built on Android's SpeechRecognizer.
 *
 * This is keyword spotting, not transcription for its own sake: the transcript
 * is matched against a configured keyword list in memory and then discarded. It
 * is never uploaded, stored, or included in an alert.
 *
 * Two device constraints shape the implementation, both documented in
 * docs/technical-limitations.md:
 *   - continuous and on-device recognition need Android 13+;
 *   - below that the recogniser stops after each utterance, so it is restarted.
 */
class SpeechRecognitionVoiceModel implements VoiceModel {
  readonly id = 'android-speech-recognizer-v1';

  private listening = false;
  private config: VoiceConfig | null = null;
  private languageIndex = 0;
  private consecutiveErrors = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private rotationTimer: ReturnType<typeof setInterval> | null = null;
  private activeLanguage: LanguageCode | null = null;
  private subscriptions: { remove(): void }[] = [];
  private predictionListeners = new Set<(p: VoicePrediction) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private availability: VoiceAvailability | null = null;
  /** Languages Android said have no offline pack on this device. */
  private noOfflinePack = new Set<LanguageCode>();

  get isListening(): boolean {
    return this.listening;
  }

  /**
   * Reports what this device can actually do.
   *
   * Availability is a device fact, not a documented constant — locale support in
   * particular varies by manufacturer and by which language packs are installed,
   * so it is queried rather than assumed.
   */
  async probe(): Promise<VoiceAvailability> {
    const androidApiLevel =
      Platform.OS === 'android' && typeof Platform.Version === 'number' ? Platform.Version : null;

    let recognitionAvailable = false;
    let onDeviceSupported = false;
    let locales: string[] = [];
    let installedLocales: string[] = [];

    const speech = getSpeechModule();
    if (!speech) {
      const availability: VoiceAvailability = {
        recognitionAvailable: false,
        continuousSupported: false,
        onDeviceSupported: false,
        androidApiLevel,
        supportedLocales: [],
        installedLocales: [],
        unavailableLanguages: [],
        noOfflinePack: [...this.noOfflinePack],
        blockedReason: NEEDS_DEV_BUILD,
      };
      this.availability = availability;
      return availability;
    }

    try {
      recognitionAvailable = speech.isRecognitionAvailable();
      onDeviceSupported = speech.supportsOnDeviceRecognition();
    } catch (error) {
      logger.warn(SCOPE, 'Could not query recogniser capabilities', error);
    }

    try {
      const result = await speech.getSupportedLocales({});
      locales = result.locales ?? [];
      installedLocales = result.installedLocales ?? [];
    } catch (error) {
      // Some devices throw here rather than returning an empty list.
      logger.warn(SCOPE, 'Could not list supported locales', error);
    }

    // The default query almost never fills in `installedLocales`, so ask the
    // on-device recogniser directly. It is absent on phones without Android
    // System Intelligence, where `package_not_found` is the normal answer and
    // not a fault — we simply learn nothing about what is downloaded, and
    // languageAvailability() reports 'ready' rather than inventing a warning.
    if (installedLocales.length === 0) {
      try {
        const onDevice = await speech.getSupportedLocales({
          androidRecognitionServicePackage: ON_DEVICE_RECOGNITION_PACKAGE,
        });
        installedLocales = onDevice.installedLocales ?? [];
        if (locales.length === 0) locales = onDevice.locales ?? [];
      } catch (error) {
        logger.debug(SCOPE, 'On-device recogniser did not report installed locales', error);
      }
    }

    const continuousSupported =
      androidApiLevel === null ? true : androidApiLevel >= ANDROID_TIRAMISU;

    const availability: VoiceAvailability = {
      recognitionAvailable,
      continuousSupported,
      onDeviceSupported,
      androidApiLevel,
      supportedLocales: locales,
      installedLocales,
      unavailableLanguages: [],
      noOfflinePack: [...this.noOfflinePack],
      blockedReason: recognitionAvailable
        ? null
        : 'No speech recogniser is available on this device.',
    };

    this.availability = availability;
    return availability;
  }

  /** Which of the requested languages this device reports as supported. */
  usableLanguages(languages: LanguageCode[]): LanguageCode[] {
    const supported = this.availability?.supportedLocales ?? [];
    // An empty list means the query failed, not that nothing is supported —
    // attempting the language and letting the recogniser refuse is more useful
    // than pre-emptively disabling it.
    if (supported.length === 0) return languages;

    return languages.filter((language) => localeListed(language, supported));
  }

  /** The last probe, for callers that only want to read it. */
  get lastAvailability(): VoiceAvailability | null {
    return this.availability;
  }

  /**
   * Asks Android to download the offline speech pack for a language.
   *
   * Android 13 can only open its own download dialog and tells us nothing more;
   * Android 14+ reports whether the pack arrived or was queued. Both outcomes
   * are reported honestly rather than claiming success, because a user who is
   * told a language is ready when it is not will find out during an emergency.
   */
  async downloadLanguagePack(language: LanguageCode): Promise<LanguagePackResult> {
    const speech = getSpeechModule();
    if (!speech) return { status: 'unavailable', message: NEEDS_DEV_BUILD };

    try {
      const result = await speech.androidTriggerOfflineModelDownload({ locale: language });
      switch (result.status) {
        case 'download_success':
          // What is installed has changed, so the cached probe is now stale.
          await this.probe();
          return { status: 'installed', message: 'The speech pack is installed and ready.' };
        case 'opened_dialog':
          return {
            status: 'pending',
            message:
              'Android is asking you to confirm the download. Finish it there, then return here and re-check.',
          };
        case 'download_scheduled':
        default:
          return {
            status: 'pending',
            message:
              'The download is queued. Android will finish it in the background, usually once you are on Wi-Fi.',
          };
      }
    } catch (error) {
      if (isNoOfflinePackError(error)) {
        // Not a fault to retry: this phone simply has no offline pack for the
        // language. Remember it so Settings stops offering the download and
        // listening stops forcing on-device recognition for it.
        logger.info(SCOPE, `No offline ${language} speech pack exists for this device`);
        this.noOfflinePack.add(language);
        if (this.availability) {
          this.availability = { ...this.availability, noOfflinePack: [...this.noOfflinePack] };
        }
        return {
          status: 'failed',
          message:
            'Google does not offer an offline pack for this language on this phone. ' +
            'It still works whenever you have mobile data or Wi-Fi.',
        };
      }
      logger.warn(SCOPE, `Could not download the ${language} speech pack`, error);
      return {
        status: 'failed',
        message:
          'Android would not download the speech pack. Add the language under ' +
          'Settings › System › Languages & input › On-device speech recognition.',
      };
    }
  }

  /** Checks without prompting — used when monitoring resumes automatically. */
  async hasPermissions(): Promise<boolean> {
    const speech = getSpeechModule();
    if (!speech) return false;
    try {
      return (await speech.getPermissionsAsync()).granted;
    } catch {
      return false;
    }
  }

  async requestPermissions(): Promise<boolean> {
    const speech = getSpeechModule();
    if (!speech) return false;
    try {
      const result = await speech.requestPermissionsAsync();
      return result.granted;
    } catch (error) {
      logger.error(SCOPE, 'Permission request failed', error);
      return false;
    }
  }

  async start(config: VoiceConfig): Promise<void> {
    if (this.listening) return;
    if (config.languages.length === 0) {
      this.emitError('No voice language is selected.');
      return;
    }
    if (!this.availability) await this.probe();
    if (this.availability && !this.availability.recognitionAvailable) {
      this.emitError(this.availability.blockedReason ?? 'Speech recognition is unavailable.');
      return;
    }
    const mayPrompt = config.requestPermissionIfNeeded !== false;
    const granted = mayPrompt
      ? await this.requestPermissions()
      : await this.hasPermissions();
    if (!granted) {
      this.emitError(
        mayPrompt
          ? 'Microphone permission is needed for voice detection.'
          : 'Voice detection is off until you grant microphone access in Safe Mode.'
      );
      return;
    }

    this.config = config;
    this.languageIndex = 0;
    this.consecutiveErrors = 0;
    this.listening = true;
    this.attachListeners();
    this.beginSession();
    this.startRotation(this.usableLanguages(config.languages).length || config.languages.length);
  }

  async stop(): Promise<void> {
    this.listening = false;
    this.stopRotation();
    this.clearRestart();
    this.detachListeners();
    try {
      getSpeechModule()?.abort();
    } catch (error) {
      logger.debug(SCOPE, 'Abort threw while stopping', error);
    }
  }

  subscribe(listener: (prediction: VoicePrediction) => void): () => void {
    this.predictionListeners.add(listener);
    return () => this.predictionListeners.delete(listener);
  }

  onError(listener: (message: string) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  private attachListeners(): void {
    this.detachListeners();
    const speech = getSpeechModule();
    if (!speech) return;
    this.subscriptions = [
      speech.addListener('result', (event) => this.onResult(event)),
      speech.addListener('error', (event) => this.onRecogniserError(event)),
      speech.addListener('end', () => this.onEnd()),
    ];
  }

  private detachListeners(): void {
    this.subscriptions.forEach((s) => s.remove());
    this.subscriptions = [];
  }

  /** Android 14+ can detect the spoken language itself, given the candidates. */
  private canAutoSwitchLanguage(): boolean {
    const api = this.availability?.androidApiLevel;
    return api !== null && api !== undefined && api >= 34;
  }

  private beginSession(): void {
    const config = this.config;
    if (!this.listening || !config) return;

    const languages = this.usableLanguages(config.languages);
    const candidates = languages.length > 0 ? languages : config.languages;
    const language = candidates[this.languageIndex % candidates.length];
    this.activeLanguage = language;

    const speech = getSpeechModule();
    if (!speech) return;

    const autoSwitch = candidates.length > 1 && this.canAutoSwitchLanguage();

    try {
      speech.start({
        lang: language,
        interimResults: true,
        continuous: this.availability?.continuousSupported ?? false,
        requiresOnDeviceRecognition: shouldRequireOnDevice(
          language,
          this.availability,
          config.preferOnDevice
        ),
        // Bias the recogniser toward every enabled language's keywords, not just
        // the active one — a Hindi word spoken while the model is on English is
        // still more likely to be transcribed usefully.
        contextualStrings: allKeywordsFor(config.languages),
        ...(autoSwitch
          ? {
              androidIntentOptions: {
                EXTRA_ENABLE_LANGUAGE_SWITCH: 'balanced',
                EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: [...candidates],
              },
            }
          : {}),
      });
      logger.debug(
        SCOPE,
        `Listening in ${language}${autoSwitch ? ' (auto language switch)' : ''}`
      );
    } catch (error) {
      logger.error(SCOPE, 'Could not start a recognition session', error);
      this.emitError('Could not start listening.');
      this.listening = false;
    }
  }

  /**
   * Cycles the active language on a timer.
   *
   * Needed only where the device cannot switch by itself. Without it, a
   * continuous session never ends, so the language never changes and only the
   * first one in the list is ever listened for.
   */
  private startRotation(languageCount: number): void {
    this.stopRotation();
    if (languageCount < 2 || this.canAutoSwitchLanguage()) return;

    this.rotationTimer = setInterval(() => {
      if (!this.listening) return;
      this.languageIndex += 1;
      try {
        getSpeechModule()?.abort();
      } catch {
        // Aborting to switch language is expected to be noisy; ignore.
      }
      this.beginSession();
    }, LANGUAGE_ROTATION_MS);
  }

  private stopRotation(): void {
    if (this.rotationTimer) {
      clearInterval(this.rotationTimer);
      this.rotationTimer = null;
    }
  }

  /** The language currently being listened for, for the diagnostics screen. */
  get currentLanguage(): LanguageCode | null {
    return this.activeLanguage;
  }

  get rotatesLanguages(): boolean {
    return this.rotationTimer !== null;
  }

  private onResult(event: { isFinal: boolean; results: { transcript: string; confidence: number }[] }): void {
    const config = this.config;
    if (!config) return;

    this.consecutiveErrors = 0;

    for (const result of event.results) {
      if (!result.transcript) continue;
      const match = matchKeywords(result.transcript, keywordSetsFor(config.languages));
      if (!match) continue;

      this.emit({
        detected: true,
        // See scoring.ts: a missing recogniser confidence arrives as 0, which
        // must not be taken at face value or every detection scores zero.
        score: voiceScore(match.confidence, result.confidence),
        keyword: match.keyword,
        language: match.language,
        exact: match.exact,
        supporting: match.supporting,
        transcript: result.transcript,
      });
      return;
    }
  }

  private onRecogniserError(event: { error: string; message: string }): void {
    // "no-speech" simply means a silent window; it is expected, not a failure.
    if (event.error === 'no-speech' || event.error === 'aborted') return;

    this.consecutiveErrors += 1;
    logger.warn(SCOPE, `Recogniser error: ${event.error}`, event.message);

    if (this.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
      this.listening = false;
      this.emitError('Voice detection stopped after repeated recogniser errors.');
    }
  }

  private onEnd(): void {
    if (!this.listening) return;
    // Below Android 13 the recogniser stops after every utterance, so continuous
    // listening has to be reconstructed by restarting it. Language rotation is
    // deliberately NOT done here: in continuous mode this never fires, which is
    // what previously pinned the recogniser to the first language forever.
    this.clearRestart();
    this.restartTimer = setTimeout(() => this.beginSession(), RESTART_DELAY_MS);
  }

  private clearRestart(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private emit(prediction: VoicePrediction): void {
    this.predictionListeners.forEach((listener) => listener(prediction));
  }

  private emitError(message: string): void {
    this.errorListeners.forEach((listener) => listener(message));
  }
}

export const voiceModel = new SpeechRecognitionVoiceModel();
