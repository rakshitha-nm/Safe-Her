import type { LanguageCode } from '@/types/settings';

export interface VoicePrediction {
  detected: boolean;
  /** 0..1. Combines the recogniser's confidence with the keyword match quality. */
  score: number;
  keyword: string | null;
  language: LanguageCode | null;
  /**
   * True when the keyword was heard verbatim, false when it was accepted with
   * one character of tolerance. Fusion treats the two very differently: a
   * verbatim distress word is a deliberate act, a tolerated one is a guess.
   */
  exact: boolean;
  /**
   * True for a supporting phrase ("stop", "ayyo", "call mum") — everyday speech
   * that is only distress in context. Counts as evidence, never as deliberate.
   * Optional so older stored predictions read as trigger matches.
   */
  supporting?: boolean;
  /**
   * What was heard. Kept in memory for the verification screen only — it is
   * never written to Firestore, never uploaded, and never put in a notification.
   */
  transcript: string | null;
}

export interface VoiceAvailability {
  /** Whether any speech recogniser exists on this device. */
  recognitionAvailable: boolean;
  /** Android 13+ (API 33). Below this, listening cannot be continuous. */
  continuousSupported: boolean;
  onDeviceSupported: boolean;
  androidApiLevel: number | null;
  supportedLocales: string[];
  installedLocales: string[];
  /** Requested languages this device cannot recognise. */
  unavailableLanguages: LanguageCode[];
  /**
   * Languages Android refused to download an offline pack for because none
   * exists for this device (SpeechRecognizer error 12). They still work online.
   */
  noOfflinePack: LanguageCode[];
  /** Null when voice detection can run in some form. */
  blockedReason: string | null;
}

/** The outcome of asking Android to fetch an offline speech pack. */
export interface LanguagePackResult {
  /**
   * `pending` covers both "Android opened its own dialog" and "the download was
   * queued": in neither case is the pack usable yet, and treating them as
   * success would tell the user a language works when it does not.
   */
  status: 'installed' | 'pending' | 'failed' | 'unavailable';
  message: string;
}

export interface VoiceConfig {
  languages: LanguageCode[];
  /** Falls back to network recognition when on-device is unavailable. */
  preferOnDevice: boolean;
  /**
   * Whether to raise the microphone permission prompt if it is not granted.
   *
   * False when monitoring resumes automatically at launch: a permission dialog
   * appearing unprompted the instant the app opens is exactly the pattern that
   * gets denied, and a denial here is permanent on Android.
   */
  requestPermissionIfNeeded?: boolean;
}

export interface VoiceModel {
  readonly id: string;
  readonly isListening: boolean;
  probe(): Promise<VoiceAvailability>;
  requestPermissions(): Promise<boolean>;
  start(config: VoiceConfig): Promise<void>;
  stop(): Promise<void>;
  subscribe(listener: (prediction: VoicePrediction) => void): () => void;
  onError(listener: (message: string) => void): () => void;
}
