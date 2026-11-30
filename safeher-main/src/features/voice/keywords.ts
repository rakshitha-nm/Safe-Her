import type { LanguageCode } from '@/types/settings';

/**
 * Distress keyword matching.
 *
 * Pure and dependency-free so the matching rules can be tested exhaustively —
 * this is the component most likely to produce a false positive, and the one
 * whose behaviour a reader of the report will want to inspect.
 *
 * Keywords are configuration, not constants scattered through the app: they are
 * declared once here and can be replaced or extended per language.
 */

export interface KeywordSet {
  language: LanguageCode;
  keywords: string[];
}

export const DEFAULT_KEYWORDS: Record<LanguageCode, string[]> = {
  'en-IN': ['help', 'help me', 'save me', 'someone help', 'let me go', 'leave me alone', 'stop it'],
  'hi-IN': ['बचाओ', 'मदद', 'मुझे बचाओ', 'छोड़ो', 'कोई मदद करो', 'मदद करो'],
  // Kannada covers the same four intents the other two do — call for help, call
  // to be saved, demand to be released, demand not to be touched — rather than
  // only the literal word for "help", which is all it had before.
  'kn-IN': [
    'ಸಹಾಯ', // sahaya — help
    'ಸಹಾಯ ಮಾಡಿ', // sahaya madi — help me
    'ದಯವಿಟ್ಟು ಸಹಾಯ ಮಾಡಿ', // dayavittu sahaya madi — please help me
    'ಯಾರಾದರೂ ಸಹಾಯ ಮಾಡಿ', // yaradaru sahaya madi — someone help
    'ಯಾರಾದರೂ ಬನ್ನಿ', // yaradaru banni — someone come
    'ಕಾಪಾಡಿ', // kapadi — save me
    'ನನ್ನನ್ನು ಕಾಪಾಡಿ', // nannannu kapadi — save me
    'ಉಳಿಸಿ', // ulisi — save
    'ಬಿಡಿ', // bidi — let go
    'ನನ್ನನ್ನು ಬಿಡಿ', // nannannu bidi — let me go
    'ಬಿಟ್ಟುಬಿಡಿ', // bittubidi — release me
    'ನನ್ನನ್ನು ಮುಟ್ಟಬೇಡಿ', // nannannu muttabedi — don't touch me
    'ಅಪಾಯ', // apaya — danger
  ],
};

/**
 * Latin transliterations, matched **whatever language the recogniser is set to**.
 *
 * Android runs one language model at a time. A phone listening in `en-IN` that
 * hears "बचाओ" does not fail silently — it transcribes what it heard using
 * English phonetics, producing something like "bachao". Without these entries
 * that transcript matches nothing, which is exactly the failure where Hindi
 * appears not to work at all.
 *
 * Every entry is chosen to be a non-word in English, so adding them cannot make
 * ordinary English speech trigger an alarm.
 */
export const ROMANISED_KEYWORDS: Record<LanguageCode, string[]> = {
  'en-IN': [],
  'hi-IN': ['bachao', 'bachaao', 'madad', 'mujhe bachao', 'madad karo', 'chodo', 'chhodo'],
  // Spellings vary with how the English recogniser hears Kannada vowel length,
  // so the common variants are listed rather than relying on edit tolerance —
  // tolerance is off for phrases, and these mostly are phrases.
  //
  // Deliberately absent: a bare "apaya" for ಅಪಾಯ. It is one edit from "papaya"
  // and from "abaya", so it would let ordinary English speech raise a tolerated
  // voice detection. The native-script form above carries that word instead.
  'kn-IN': [
    'sahaya',
    'sahaaya',
    'sahaya madi',
    'sahaya maadi',
    'sahaaya maadi',
    'dayavittu sahaya madi',
    'yaradaru sahaya madi',
    'yaradaru banni',
    'kapadi',
    'kaapaadi',
    'kaapadi',
    'nanna kapadi',
    'nannannu kapadi',
    'ulisi',
    'nanna ulisi',
    'bidi',
    'nanna bidi',
    'nannannu bidi',
    'bittubidi',
    'bittu bidi',
    'muttabedi',
    'mutta bedi',
    'nanna muttabedi',
    'nannannu muttabedi',
  ],
};

export interface KeywordMatch {
  keyword: string;
  language: LanguageCode;
  /** False when matched with one character of tolerance. */
  exact: boolean;
  /** 1.0 for an exact match, lower for a tolerated one. */
  confidence: number;
}

const FUZZY_CONFIDENCE = 0.75;

/**
 * Words shorter than this are matched exactly only. Tolerating an edit in a
 * four-letter word turns "hello" into "help" and every greeting into an alarm.
 */
const MIN_FUZZY_LENGTH = 5;

/** Lower-cases, strips punctuation, and collapses whitespace. */
export function normaliseTranscript(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,!?;:"'`()\[\]{}<>/\\|~^*_+=–—-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Levenshtein distance, capped: returns `limit + 1` as soon as it is exceeded. */
export function editDistance(a: string, b: string, limit = 1): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length];
}

function containsPhrase(haystackTokens: string[], phraseTokens: string[]): boolean {
  if (phraseTokens.length > haystackTokens.length) return false;
  for (let i = 0; i <= haystackTokens.length - phraseTokens.length; i += 1) {
    let all = true;
    for (let j = 0; j < phraseTokens.length; j += 1) {
      if (haystackTokens[i + j] !== phraseTokens[j]) {
        all = false;
        break;
      }
    }
    if (all) return true;
  }
  return false;
}

/**
 * Finds the strongest keyword in a transcript.
 *
 * Multi-word phrases must appear as a contiguous run of whole words, so "help"
 * inside "helplessly" does not fire. Exact matches always win over tolerated
 * ones, and longer keywords win over shorter, so "save me" is preferred to the
 * bare word it contains.
 */
export function matchKeywords(transcript: string, sets: KeywordSet[]): KeywordMatch | null {
  const normalised = normaliseTranscript(transcript);
  if (!normalised) return null;
  const tokens = normalised.split(' ');

  let best: KeywordMatch | null = null;

  const consider = (candidate: KeywordMatch) => {
    if (!best) {
      best = candidate;
      return;
    }
    if (candidate.confidence > best.confidence) best = candidate;
    else if (
      candidate.confidence === best.confidence &&
      candidate.keyword.length > best.keyword.length
    ) {
      best = candidate;
    }
  };

  for (const set of sets) {
    for (const keyword of set.keywords) {
      const phraseTokens = normaliseTranscript(keyword).split(' ');
      if (phraseTokens.length === 0 || phraseTokens[0] === '') continue;

      if (containsPhrase(tokens, phraseTokens)) {
        consider({ keyword, language: set.language, exact: true, confidence: 1 });
        continue;
      }

      // Tolerate a single character of recognition error, but only for words
      // long enough that one edit cannot reach an unrelated common word.
      if (phraseTokens.length === 1 && phraseTokens[0].length >= MIN_FUZZY_LENGTH) {
        for (const token of tokens) {
          if (editDistance(token, phraseTokens[0], 1) === 1) {
            consider({
              keyword,
              language: set.language,
              exact: false,
              confidence: FUZZY_CONFIDENCE,
            });
            break;
          }
        }
      }
    }
  }

  return best;
}

/**
 * Builds keyword sets for the languages a user has enabled.
 *
 * Each language contributes both its native script and its Latin
 * transliterations, so a keyword is recognised whichever language model happens
 * to be active on the device.
 */
export function keywordSetsFor(languages: LanguageCode[]): KeywordSet[] {
  return languages.map((language) => ({
    language,
    keywords: [...DEFAULT_KEYWORDS[language], ...ROMANISED_KEYWORDS[language]],
  }));
}

/** Every keyword across the enabled languages, for biasing the recogniser. */
export function allKeywordsFor(languages: LanguageCode[]): string[] {
  return keywordSetsFor(languages).flatMap((set) => set.keywords);
}
