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
  /** Trigger phrases: a verbatim match may start the countdown on its own. */
  keywords: string[];
  /** Supporting phrases: evidence, but never enough alone. See SUPPORTING_KEYWORDS. */
  supporting?: string[];
}

/**
 * Trigger phrases — unmistakable calls for help.
 *
 * Heard verbatim, one of these starts the verification countdown on its own, so
 * every entry must be something people do not say in ordinary conversation.
 * Anything that also turns up in everyday speech belongs in SUPPORTING_KEYWORDS.
 */
export const DEFAULT_KEYWORDS: Record<LanguageCode, string[]> = {
  'en-IN': [
    'help',
    'help me',
    'help help',
    'help me please',
    'please help',
    'please help me',
    'someone help',
    'somebody help',
    'somebody help me',
    'anyone help',
    'save me',
    'someone save me',
    'let go of me',
    'leave me alone',
    'get away from me',
    'get off me',
    'stay away from me',
    "don't touch me",
    'do not touch me',
    'stop it',
    'i need help',
    "i'm in danger",
    'i am in danger',
    'someone is following me',
    'he is following me',
    "he's following me",
    'call the police',
    'call police',
    'call 112',
    'call an ambulance',
  ],
  'hi-IN': [
    'बचाओ',
    'मुझे बचाओ',
    'कोई बचाओ',
    'बचा लो',
    'मुझे बचा लो',
    'मदद',
    'मदद करो',
    'कोई मदद करो',
    'मेरी मदद करो',
    'कृपया मदद करो',
    'मुझे मदद चाहिए',
    'मुझे छोड़ दो',
    'छोड़ दो मुझे',
    'मुझे छोड़ो',
    'मुझे जाने दो',
    'मत छुओ',
    'मुझे मत छुओ',
    'हाथ मत लगाओ',
    'मुझसे दूर रहो',
    'मैं खतरे में हूँ',
    'मैं ख़तरे में हूँ',
    'वो मेरा पीछा कर रहा है',
    'कोई मेरा पीछा कर रहा है',
    'पुलिस बुलाओ',
    'पुलिस को बुलाओ',
    'पुलिस को फ़ोन करो',
    'एम्बुलेंस बुलाओ',
    // English words as the Hindi recogniser writes them.
    'हेल्प',
    'हेल्प करो',
    'हेल्प मी',
    'सेव मी',
  ],
  'kn-IN': [
    'ಸಹಾಯ', // sahaya — help
    'ಸಹಾಯ ಮಾಡಿ', // help me
    'ನನಗೆ ಸಹಾಯ ಮಾಡಿ', // help me
    'ದಯವಿಟ್ಟು ಸಹಾಯ ಮಾಡಿ', // please help
    'ಯಾರಾದರೂ ಸಹಾಯ ಮಾಡಿ', // someone help
    'ತಕ್ಷಣ ಸಹಾಯ ಮಾಡಿ', // help immediately
    'ಅಮ್ಮಾ ಸಹಾಯ ಮಾಡಿ', // mother, help
    'ಅಪ್ಪಾ ಸಹಾಯ ಮಾಡಿ', // father, help
    'ನನಗೆ ಸಹಾಯ ಬೇಕು', // I need help
    'ಯಾರಾದರೂ ಬನ್ನಿ', // someone come
    'ನನ್ನನ್ನು ಕಾಪಾಡಲು ಬನ್ನಿ', // come and save me
    'ಕಾಪಾಡಿ', // kapadi — save me
    'ನನ್ನನ್ನು ಕಾಪಾಡಿ', // save me
    'ರಕ್ಷಿಸಿ', // rakshisi — protect me
    'ನನ್ನನ್ನು ರಕ್ಷಿಸಿ', // protect me
    'ನನಗೆ ರಕ್ಷಣೆ ಬೇಕು', // I need protection
    'ನನ್ನನ್ನು ಉಳಿಸಿ', // save me
    'ದಯವಿಟ್ಟು ನನ್ನನ್ನು ಉಳಿಸಿ', // please save me
    'ಬಚಾವ್ ಮಾಡಿ', // bachav madi — rescue me
    'ನನ್ನನ್ನು ಬಿಡಿ', // let me go
    'ನನ್ನನ್ನು ಬಿಡು', // let me go (informal)
    'ನನ್ನನ್ನು ಹೋಗಲು ಬಿಡಿ', // let me leave
    'ನನ್ನನ್ನು ಮುಟ್ಟಬೇಡಿ', // don't touch me
    'ನನ್ನನ್ನು ಹೊಡೆಯಬೇಡಿ', // don't hit me
    'ನನ್ನನ್ನು ಎಳೆಯಬೇಡಿ', // don't drag me
    'ನನ್ನನ್ನು ಕರೆದೊಯ್ಯಬೇಡಿ', // don't take me away
    'ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸಬೇಡಿ', // don't follow me
    'ನನ್ನಿಂದ ದೂರ ಹೋಗಿ', // get away from me
    'ಅಪಾಯದಲ್ಲಿದ್ದೇನೆ', // I am in danger
    'ನಾನು ಅಪಾಯದಲ್ಲಿದ್ದೇನೆ', // I am in danger
    'ನನಗೆ ಅಪಾಯವಿದೆ', // I am in danger
    'ನಾನು ಸುರಕ್ಷಿತವಾಗಿಲ್ಲ', // I am not safe
    'ನಾನು ಸಿಲುಕಿಕೊಂಡಿದ್ದೇನೆ', // I am trapped
    'ಅವನು ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾನೆ', // he is following me
    'ಯಾರೋ ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾರೆ', // someone is following me
    'ಯಾರೋ ನನ್ನನ್ನು ಕಾಡುತ್ತಿದ್ದಾರೆ', // someone is harassing me
    'ನನ್ನನ್ನು ಯಾರೋ ಹಿಡಿದಿದ್ದಾರೆ', // someone has grabbed me
    'ನನ್ನನ್ನು ಬಲವಂತ ಮಾಡುತ್ತಿದ್ದಾರೆ', // they are forcing me
    'ಪೊಲೀಸರನ್ನು ಕರೆಸಿ', // call the police
    'ಪೊಲೀಸರಿಗೆ ಕರೆ ಮಾಡಿ', // call the police
    'ಆಂಬುಲೆನ್ಸ್ ಕರೆಸಿ', // call an ambulance
  ],
};

/**
 * Supporting phrases — distress in context, ordinary speech out of it.
 *
 * "Stop", "don't", "come quickly", "call mum", "ayyo": all of these are said in
 * a struggle, and all are said a dozen times a day otherwise. A match counts as
 * voice evidence — it raises the threat level and combines with motion — but is
 * never treated as deliberate, so it cannot start the countdown on its own.
 *
 * Bare ಬಿಡಿ, ಬಿಟ್ಟುಬಿಡಿ, ಉಳಿಸಿ, ಅಪಾಯ and छोड़ो were trigger words until
 * 22 Nov 2026 and were moved here: each is everyday speech ("leave it", "save
 * money", "danger" in conversation, "forget it") and would have started the
 * countdown in normal talk. Their unambiguous forms ("ನನ್ನನ್ನು ಬಿಡಿ",
 * "मुझे छोड़ दो") remain triggers.
 */
export const SUPPORTING_KEYWORDS: Record<LanguageCode, string[]> = {
  'en-IN': [
    // "let me go" was a trigger until 22 Nov 2026; "let me go and check"
    // started the countdown. "let go of me" carries the distress meaning.
    'let me go',
    'please stop',
    'stop stop',
    'no no no',
    'go away',
    'leave me',
    "i'm scared",
    'i am scared',
    'is anyone there',
    'is someone there',
  ],
  'hi-IN': [
    'छोड़ो',
    'छोड़ दो',
    'जाने दो',
    'रुको',
    'मत करो',
    'नहीं नहीं',
    'दूर रहो',
    'कोई है',
    'मुझे डर लग रहा है',
    'माँ को फ़ोन करो',
    'पापा को फ़ोन करो',
    'अरे बाप रे',
  ],
  'kn-IN': [
    'ಬಿಡಿ', // leave it / let go
    'ಬಿಟ್ಟುಬಿಡಿ', // leave it
    'ಬೇಡ', // don't / no
    'ನಿಲ್ಲಿಸಿ', // stop
    'ಉಳಿಸಿ', // save (also: save money)
    'ಅಪಾಯ', // danger
    'ಅಯ್ಯೋ', // ayyo
    'ಅಯ್ಯಯ್ಯೋ', // ayyayyo
    'ಬೇಗ ಬನ್ನಿ', // come quickly
    'ತಕ್ಷಣ ಬನ್ನಿ', // come immediately
    'ದೂರ ಇರಿ', // stay away
    'ನನಗೆ ಭಯವಾಗುತ್ತಿದೆ', // I am scared
    'ನನಗೆ ತೊಂದರೆಯಾಗುತ್ತಿದೆ', // I am in trouble
    'ನನ್ನನ್ನು ಬಿಡುವುದಿಲ್ಲ', // they won't let me go
    'ನನ್ನನ್ನು ಹುಡುಕಿ', // find me
    'ನನ್ನ ಮಾತು ಕೇಳಿ', // listen to me
    'ಯಾರಾದರೂ ಇದ್ದೀರಾ', // is anyone there
    'ಯಾರಾದರೂ ಕೇಳುತ್ತಿದ್ದೀರಾ', // can anyone hear me
    'ಇಲ್ಲಿ ಯಾರೂ ಇಲ್ಲ', // there is no one here
    'ನನ್ನ ಮನೆಗೆ ಕರೆ ಮಾಡಿ', // call my home
    'ಅಮ್ಮನಿಗೆ ಕರೆ ಮಾಡಿ', // call mum
    'ಅಪ್ಪನಿಗೆ ಕರೆ ಮಾಡಿ', // call dad
    'ನನ್ನ ಕುಟುಂಬಕ್ಕೆ ತಿಳಿಸಿ', // tell my family
    // Deliberately absent: ಇಲ್ಲಿ ಬನ್ನಿ ("come here"). It was supplied both as a
    // distress sample and as a normal-speech sample, which is exactly the
    // ambiguity that makes it useless as evidence.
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
  'hi-IN': [
    'bachao',
    'bachaao',
    'mujhe bachao',
    'koi bachao',
    'bacha lo',
    'mujhe bacha lo',
    'madad',
    'madad karo',
    'meri madad karo',
    'mujhe chhod do',
    'mujhe chod do',
    'chhod do mujhe',
    'mujhe jaane do',
    'mat chhuo',
    'mujhe mat chhuo',
    'haath mat lagao',
    'mujhse door raho',
    'police bulao',
    'police ko bulao',
  ],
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
    'nanage sahaya madi',
    'nanage sahaya beku',
    'dayavittu sahaya madi',
    'yaradaru sahaya madi',
    'yaradaru banni',
    'kapadi',
    'kaapaadi',
    'kaapadi',
    'nanna kapadi',
    'nannannu kapadi',
    'rakshisi',
    'nanna rakshisi',
    'nannannu rakshisi',
    'nanna ulisi',
    'nannannu ulisi',
    'bachav madi',
    'bachaav maadi',
    'nanna bidi',
    'nannannu bidi',
    'nannannu bidu',
    'muttabedi',
    'mutta bedi',
    'nanna muttabedi',
    'nannannu muttabedi',
    'polisarannu karesi',
  ],
};

/** Latin transliterations of supporting phrases. Same non-English rule applies. */
export const ROMANISED_SUPPORTING: Record<LanguageCode, string[]> = {
  'en-IN': [],
  'hi-IN': ['chodo', 'chhodo', 'chhod do', 'jaane do', 'ruko', 'door raho', 'koi hai'],
  'kn-IN': ['bidi', 'bittubidi', 'bittu bidi', 'ulisi', 'beda', 'nillisi', 'ayyo', 'ayyayyo', 'bega banni'],
};

export interface KeywordMatch {
  keyword: string;
  language: LanguageCode;
  /** False when matched with one character of tolerance. */
  exact: boolean;
  /** 1.0 for an exact trigger match, lower for a tolerated or supporting one. */
  confidence: number;
  /** True when the phrase is supporting-only and must never escalate alone. */
  supporting: boolean;
}

const FUZZY_CONFIDENCE = 0.75;

/**
 * A supporting phrase is evidence, not a call for help. Below a tolerated
 * trigger so a trigger always wins when both appear, and comfortably above the
 * fusion noise floor so it still counts.
 */
export const SUPPORTING_CONFIDENCE = 0.7;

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
        consider({ keyword, language: set.language, exact: true, confidence: 1, supporting: false });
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
              supporting: false,
            });
            break;
          }
        }
      }
    }

    // Supporting phrases match verbatim only. Tolerating an edit in a phrase
    // that is already everyday speech would only widen the net further.
    for (const phrase of set.supporting ?? []) {
      const phraseTokens = normaliseTranscript(phrase).split(' ');
      if (phraseTokens[0] === '') continue;
      if (containsPhrase(tokens, phraseTokens)) {
        consider({
          keyword: phrase,
          language: set.language,
          exact: true,
          confidence: SUPPORTING_CONFIDENCE,
          supporting: true,
        });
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
    supporting: [...SUPPORTING_KEYWORDS[language], ...ROMANISED_SUPPORTING[language]],
  }));
}

/** Every keyword across the enabled languages, for biasing the recogniser. */
export function allKeywordsFor(languages: LanguageCode[]): string[] {
  return keywordSetsFor(languages).flatMap((set) => [...set.keywords, ...(set.supporting ?? [])]);
}
