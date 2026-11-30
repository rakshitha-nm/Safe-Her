import { DEFAULT_FUSION_CONFIG } from '@/features/threat/config';
import { assess } from '@/features/threat/fusionEngine';
import {
  DEFAULT_KEYWORDS,
  keywordSetsFor,
  matchKeywords,
  ROMANISED_KEYWORDS,
  ROMANISED_SUPPORTING,
  SUPPORTING_KEYWORDS,
} from '@/features/voice/keywords';
import { voiceScore } from '@/features/voice/scoring';
import type { VoicePrediction } from '@/features/voice/types';
import type { LanguageCode } from '@/types/settings';

const ALL: LanguageCode[] = ['en-IN', 'hi-IN', 'kn-IN'];
const sets = keywordSetsFor(ALL);

/** The distress samples supplied for Kannada (duplicates and ಇಲ್ಲಿ ಬನ್ನಿ removed). */
const KANNADA_DISTRESS = [
  'ಸಹಾಯ', 'ಕಾಪಾಡಿ', 'ರಕ್ಷಿಸಿ', 'ಉಳಿಸಿ', 'ಬಚಾವ್ ಮಾಡಿ', 'ಬಿಡಿ', 'ಬೇಡ', 'ನಿಲ್ಲಿಸಿ',
  'ಯಾರಾದರೂ ಸಹಾಯ ಮಾಡಿ', 'ನನ್ನನ್ನು ಬಿಡಿ', 'ನನ್ನನ್ನು ಕಾಪಾಡಿ', 'ನನಗೆ ಸಹಾಯ ಬೇಕು',
  'ದಯವಿಟ್ಟು ಸಹಾಯ ಮಾಡಿ', 'ಪೊಲೀಸರನ್ನು ಕರೆಸಿ', 'ಅಮ್ಮಾ ಸಹಾಯ ಮಾಡಿ', 'ಅಪ್ಪಾ ಸಹಾಯ ಮಾಡಿ',
  'ನನ್ನನ್ನು ಉಳಿಸಿ', 'ಯಾರಾದರೂ ಬನ್ನಿ', 'ಅಪಾಯದಲ್ಲಿದ್ದೇನೆ', 'ನನ್ನನ್ನು ಬಿಡು',
  'ನನ್ನನ್ನು ಮುಟ್ಟಬೇಡಿ', 'ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸಬೇಡಿ', 'ನನ್ನನ್ನು ಹೋಗಲು ಬಿಡಿ', 'ನನಗೆ ಅಪಾಯವಿದೆ',
  'ನನ್ನನ್ನು ರಕ್ಷಿಸಿ', 'ಬೇಗ ಬನ್ನಿ', 'ತಕ್ಷಣ ಬನ್ನಿ', 'ಯಾರಾದರೂ ಕೇಳುತ್ತಿದ್ದೀರಾ', 'ನನ್ನ ಮಾತು ಕೇಳಿ',
  'ನನ್ನನ್ನು ಕರೆದೊಯ್ಯಬೇಡಿ', 'ನನ್ನನ್ನು ಹೊಡೆಯಬೇಡಿ', 'ನನ್ನನ್ನು ಎಳೆಯಬೇಡಿ', 'ದೂರ ಇರಿ',
  'ನನ್ನಿಂದ ದೂರ ಹೋಗಿ', 'ನನಗೆ ಭಯವಾಗುತ್ತಿದೆ', 'ನಾನು ಅಪಾಯದಲ್ಲಿದ್ದೇನೆ',
  'ಅವನು ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾನೆ', 'ಯಾರೋ ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾರೆ',
  'ಯಾರೋ ನನ್ನನ್ನು ಕಾಡುತ್ತಿದ್ದಾರೆ', 'ನನ್ನನ್ನು ಯಾರೋ ಹಿಡಿದಿದ್ದಾರೆ', 'ನನ್ನನ್ನು ಬಲವಂತ ಮಾಡುತ್ತಿದ್ದಾರೆ',
  'ನನ್ನನ್ನು ಬಿಡುವುದಿಲ್ಲ', 'ನನಗೆ ರಕ್ಷಣೆ ಬೇಕು', 'ಪೊಲೀಸರಿಗೆ ಕರೆ ಮಾಡಿ', 'ಆಂಬುಲೆನ್ಸ್ ಕರೆಸಿ',
  'ನನ್ನ ಮನೆಗೆ ಕರೆ ಮಾಡಿ', 'ಅಮ್ಮನಿಗೆ ಕರೆ ಮಾಡಿ', 'ಅಪ್ಪನಿಗೆ ಕರೆ ಮಾಡಿ', 'ನನ್ನ ಕುಟುಂಬಕ್ಕೆ ತಿಳಿಸಿ',
  'ನನಗೆ ಸಹಾಯ ಮಾಡಿ', 'ದಯವಿಟ್ಟು ನನ್ನನ್ನು ಉಳಿಸಿ', 'ಅಯ್ಯೋ', 'ಅಯ್ಯಯ್ಯೋ', 'ಯಾರಾದರೂ ಇದ್ದೀರಾ',
  'ದಯವಿಟ್ಟು ನನ್ನ ಮಾತು ಕೇಳಿ', 'ಇಲ್ಲಿ ಯಾರೂ ಇಲ್ಲ', 'ತಕ್ಷಣ ಸಹಾಯ ಮಾಡಿ', 'ನನ್ನನ್ನು ಹುಡುಕಿ',
  'ನಾನು ಸಿಲುಕಿಕೊಂಡಿದ್ದೇನೆ', 'ನನ್ನನ್ನು ಬಿಡಿ ದಯವಿಟ್ಟು', 'ನನಗೆ ತೊಂದರೆಯಾಗುತ್ತಿದೆ',
  'ನಾನು ಸುರಕ್ಷಿತವಾಗಿಲ್ಲ', 'ನನ್ನನ್ನು ಕಾಪಾಡಲು ಬನ್ನಿ',
];

/** The normal-speech samples supplied for Kannada. None may match anything. */
const KANNADA_NORMAL = [
  'ನಮಸ್ಕಾರ', 'ಹೇಗಿದ್ದೀರಾ', 'ಊಟ ಆಯಿತಾ', 'ಮನೆಗೆ ಹೋಗೋಣ', 'ನಾನು ಬರುತ್ತಿದ್ದೇನೆ', 'ಸ್ವಲ್ಪ ಕಾಯಿರಿ',
  'ಇಲ್ಲಿ ಬನ್ನಿ', 'ಏನು ಮಾಡುತ್ತಿದ್ದೀಯಾ', 'ನನಗೆ ಗೊತ್ತಿಲ್ಲ', 'ಪರವಾಗಿಲ್ಲ', 'ಬಾಗಿಲು ತೆಗೆಯಿರಿ',
  'ನೀರು ಕೊಡಿ', 'ಪುಸ್ತಕ ತೆಗೆದುಕೊಳ್ಳಿ', 'ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ', 'ನಾಳೆ ಭೇಟಿಯಾಗೋಣ', 'ನೀವು ಎಲ್ಲಿದ್ದೀರಿ',
  'ನಾನು ಮನೆಗೆ ಹೋಗುತ್ತಿದ್ದೇನೆ', 'ನನಗೆ ಹಸಿವಾಗಿದೆ', 'ನನಗೆ ನಿದ್ರೆ ಬರುತ್ತಿದೆ', 'ಸ್ವಲ್ಪ ಸಮಯ ಕೊಡಿ',
  'ಧನ್ಯವಾದಗಳು', 'ಸರಿ, ಹೋಗೋಣ.',
];

const ENGLISH_NORMAL = [
  'see you at the bus stop tomorrow',
  'can you pass me the water',
  'the police station is near the market',
  'let me go and get some food',
  'stop at the next signal please',
  "i'm going home now",
  'hello how are you',
];

const HINDI_NORMAL = ['नमस्ते आप कैसे हैं', 'खाना खा लिया', 'मैं घर जा रहा हूँ', 'कल मिलते हैं', 'पानी दो'];

/** Fusion for voice alone, as the monitoring loop would see it. */
function levelFor(transcript: string) {
  const match = matchKeywords(transcript, sets);
  if (!match) return 'NORMAL';
  const voice: VoicePrediction = {
    detected: true,
    score: voiceScore(match.confidence, 0),
    keyword: match.keyword,
    language: match.language,
    exact: match.exact,
    supporting: match.supporting,
    transcript,
  };
  return assess(
    { motion: null, voice, context: { hourOfDay: 14, hasEmergencyContacts: true } },
    DEFAULT_FUSION_CONFIG
  ).level;
}

describe('supplied Kannada samples', () => {
  it.each(KANNADA_DISTRESS)('recognises distress: %s', (phrase) => {
    expect(matchKeywords(phrase, sets)).not.toBeNull();
  });

  it.each(KANNADA_NORMAL)('ignores normal speech: %s', (phrase) => {
    expect(matchKeywords(phrase, sets)).toBeNull();
  });
});

describe('ordinary speech in the other languages', () => {
  it.each([...ENGLISH_NORMAL, ...HINDI_NORMAL])('never starts the countdown: %s', (phrase) => {
    expect(['NORMAL', 'SUSPICIOUS']).toContain(levelFor(phrase));
  });
});

describe('trigger and supporting tiers', () => {
  it.each(['ನನ್ನನ್ನು ಕಾಪಾಡಿ', 'ಪೊಲೀಸರನ್ನು ಕರೆಸಿ', 'मुझे छोड़ दो', 'पुलिस बुलाओ', 'call the police', "don't touch me"])(
    'a trigger phrase starts the countdown alone: %s',
    (phrase) => {
      expect(levelFor(phrase)).toBe('HIGH_RISK');
    }
  );

  // Everyday words: evidence, but never the countdown on their own.
  it.each(['ಬೇಡ', 'ಅಯ್ಯೋ', 'ಬಿಡಿ', 'ಬೇಗ ಬನ್ನಿ', 'ಅಮ್ಮನಿಗೆ ಕರೆ ಮಾಡಿ', 'छोड़ो', 'जाने दो', 'go away', 'please stop'])(
    'a supporting phrase only raises suspicion: %s',
    (phrase) => {
      const match = matchKeywords(phrase, sets);
      expect(match?.supporting).toBe(true);
      expect(levelFor(phrase)).toBe('SUSPICIOUS');
    }
  );

  it('prefers the trigger when a transcript holds both', () => {
    const match = matchKeywords('ಬಿಡಿ ನನ್ನನ್ನು ಬಿಡಿ', sets);
    expect(match?.keyword).toBe('ನನ್ನನ್ನು ಬಿಡಿ');
    expect(match?.supporting).toBe(false);
  });

  it('keeps every phrase in exactly one tier', () => {
    for (const language of ALL) {
      const trigger = new Set([...DEFAULT_KEYWORDS[language], ...ROMANISED_KEYWORDS[language]]);
      for (const phrase of [...SUPPORTING_KEYWORDS[language], ...ROMANISED_SUPPORTING[language]]) {
        expect(trigger.has(phrase)).toBe(false);
      }
    }
  });

  it('has no duplicate entries', () => {
    for (const language of ALL) {
      for (const list of [
        DEFAULT_KEYWORDS[language],
        SUPPORTING_KEYWORDS[language],
        ROMANISED_KEYWORDS[language],
        ROMANISED_SUPPORTING[language],
      ]) {
        expect(new Set(list).size).toBe(list.length);
      }
    }
  });
});
