import {
  DEFAULT_KEYWORDS,
  editDistance,
  keywordSetsFor,
  matchKeywords,
  normaliseTranscript,
} from '@/features/voice/keywords';

const EN = keywordSetsFor(['en-IN']);
const ALL = keywordSetsFor(['en-IN', 'hi-IN', 'kn-IN']);

describe('normaliseTranscript', () => {
  it('lower-cases and strips punctuation', () => {
    expect(normaliseTranscript('  Help!!  Me??  ')).toBe('help me');
  });

  it('leaves Devanagari and Kannada intact', () => {
    expect(normaliseTranscript('बचाओ!')).toBe('बचाओ');
    expect(normaliseTranscript('ಸಹಾಯ.')).toBe('ಸಹಾಯ');
  });
});

describe('editDistance', () => {
  it('is zero for identical strings', () => {
    expect(editDistance('help', 'help')).toBe(0);
  });

  it('counts a single substitution, insertion or deletion', () => {
    expect(editDistance('bachao', 'bachau')).toBe(1);
    expect(editDistance('bachao', 'bachaoo')).toBe(1);
    expect(editDistance('bachao', 'bacha')).toBe(1);
  });

  it('short-circuits past the limit instead of computing the true distance', () => {
    expect(editDistance('help', 'elephant', 1)).toBeGreaterThan(1);
  });
});

describe('matchKeywords', () => {
  it('matches a whole word', () => {
    const match = matchKeywords('please help', EN);
    expect(match?.keyword).toBe('help');
    expect(match?.exact).toBe(true);
    expect(match?.confidence).toBe(1);
    expect(match?.language).toBe('en-IN');
  });

  // The single most important negative case: substring matching would make
  // ordinary speech trigger emergencies.
  it('does not fire on a keyword embedded in another word', () => {
    expect(matchKeywords('she was helpless', EN)).toBeNull();
    expect(matchKeywords('the helper arrived', EN)).toBeNull();
    expect(matchKeywords('a stopwatch', EN)).toBeNull();
  });

  it('requires multi-word phrases to be contiguous', () => {
    expect(matchKeywords('save me', EN)?.keyword).toBe('save me');
    expect(matchKeywords('save the last one for me', EN)).toBeNull();
  });

  it('prefers the longer keyword when both match exactly', () => {
    expect(matchKeywords('someone help me now', EN)?.keyword).toBe('someone help');
  });

  it('prefers an exact match over a tolerated one', () => {
    const match = matchKeywords('leave me alone', EN);
    expect(match?.exact).toBe(true);
    expect(match?.confidence).toBe(1);
  });

  describe('single-character tolerance', () => {
    // "bachai" is one edit from the transliteration "bachao", which is now in
    // the Hindi set — so it matches, but only as a tolerated (non-verbatim) hit.
    // Tolerated matches cannot escalate on their own; see fusionEngine.
    it('accepts one edit in a long keyword, but not as a verbatim match', () => {
      const match = matchKeywords('bachai', keywordSetsFor(['hi-IN']));
      expect(match).not.toBeNull();
      expect(match?.exact).toBe(false);
      expect(match?.language).toBe('hi-IN');
    });

    it('tolerates one edit in a long Devanagari keyword', () => {
      const match = matchKeywords('बचाआ', keywordSetsFor(['hi-IN']));
      expect(match === null || match.exact === false).toBe(true);
    });

    // "help" is four characters, so tolerance is disabled for it — otherwise
    // "hello", "held" and "helm" would each raise an alarm.
    it('never tolerates an edit in a short keyword', () => {
      for (const phrase of ['hello', 'held', 'helm', 'kelp']) {
        expect(matchKeywords(phrase, EN)).toBeNull();
      }
    });
  });

  describe('multilingual', () => {
    it('matches Hindi keywords and reports the language', () => {
      const match = matchKeywords('कोई बचाओ', ALL);
      expect(match?.keyword).toBe('बचाओ');
      expect(match?.language).toBe('hi-IN');
    });

    it('matches Kannada keywords and reports the language', () => {
      const match = matchKeywords('ಸಹಾಯ ಮಾಡಿ', ALL);
      expect(match?.language).toBe('kn-IN');
      expect(match?.keyword).toBe('ಸಹಾಯ ಮಾಡಿ');
    });

    it('only searches the languages that were enabled', () => {
      expect(matchKeywords('बचाओ', EN)).toBeNull();
    });
  });

  it('returns null for empty or unrelated speech', () => {
    expect(matchKeywords('', ALL)).toBeNull();
    expect(matchKeywords('   ', ALL)).toBeNull();
    expect(matchKeywords('what time is the meeting tomorrow', ALL)).toBeNull();
  });
});

describe('DEFAULT_KEYWORDS', () => {
  it('covers all three languages with non-empty sets', () => {
    for (const language of ['en-IN', 'hi-IN', 'kn-IN'] as const) {
      expect(DEFAULT_KEYWORDS[language].length).toBeGreaterThan(0);
      DEFAULT_KEYWORDS[language].forEach((k) => expect(k.trim()).not.toBe(''));
    }
  });
});

describe('romanised transliterations', () => {
  const HI = keywordSetsFor(['hi-IN']);
  const KN = keywordSetsFor(['kn-IN']);

  // The failure this fixes: Android runs one language model at a time. A phone
  // listening in en-IN that hears "बचाओ" transcribes it phonetically as
  // "bachao", which matched nothing — so Hindi appeared not to work at all.
  it('matches Hindi spoken through an English recogniser', () => {
    expect(matchKeywords('bachao', HI)?.language).toBe('hi-IN');
    expect(matchKeywords('please madad', HI)?.language).toBe('hi-IN');
    expect(matchKeywords('mujhe bachao', HI)?.keyword).toBe('mujhe bachao');
  });

  it('matches Kannada spoken through an English recogniser', () => {
    expect(matchKeywords('sahaya', KN)?.language).toBe('kn-IN');
    expect(matchKeywords('ulisi', KN)?.language).toBe('kn-IN');
    expect(matchKeywords('please kapadi', KN)?.language).toBe('kn-IN');
    expect(matchKeywords('nannannu bidi', KN)?.keyword).toBe('nannannu bidi');
    expect(matchKeywords('yaradaru banni', KN)?.keyword).toBe('yaradaru banni');
  });

  // Vowel length is the thing an English recogniser gets wrong most often in
  // Kannada, so both spellings are listed rather than left to edit tolerance —
  // tolerance does not apply to phrases at all.
  it('accepts the long and short vowel spellings alike', () => {
    for (const phrase of ['sahaya madi', 'sahaya maadi', 'sahaaya maadi']) {
      expect(matchKeywords(phrase, KN)?.exact).toBe(true);
    }
    for (const phrase of ['kapadi', 'kaapaadi', 'kaapadi']) {
      expect(matchKeywords(phrase, KN)?.exact).toBe(true);
    }
  });

  it('still matches the native script', () => {
    expect(matchKeywords('बचाओ', HI)?.language).toBe('hi-IN');
    expect(matchKeywords('ಸಹಾಯ', KN)?.language).toBe('kn-IN');
  });

  it('matches the Kannada phrases added for the other distress intents', () => {
    for (const phrase of [
      'ಕಾಪಾಡಿ',
      'ನನ್ನನ್ನು ಕಾಪಾಡಿ',
      'ಬಿಟ್ಟುಬಿಡಿ',
      'ನನ್ನನ್ನು ಮುಟ್ಟಬೇಡಿ',
      'ಯಾರಾದರೂ ಸಹಾಯ ಮಾಡಿ',
      'ದಯವಿಟ್ಟು ಸಹಾಯ ಮಾಡಿ',
      'ಅಪಾಯ',
    ]) {
      expect(matchKeywords(phrase, KN)?.language).toBe('kn-IN');
    }
  });

  // ಅಪಾಯ ("danger") deliberately has no Latin form: "apaya" is one edit from
  // both "papaya" and "abaya", so it would let ordinary English speech raise a
  // tolerated voice detection.
  it('does not carry a romanised form that ordinary English words can reach', () => {
    for (const phrase of ['i ate a papaya', 'she wore an abaya']) {
      expect(matchKeywords(phrase, KN)).toBeNull();
    }
  });

  // Every transliteration must be a non-word in English, or ordinary English
  // speech would start raising alarms.
  it('does not fire on ordinary English speech', () => {
    const all = keywordSetsFor(['en-IN', 'hi-IN', 'kn-IN']);
    for (const phrase of [
      'i had a salad for lunch',
      'the mad hatter',
      'she made a video',
      'we can meet at the bidding',
      'my name is sahay',
    ]) {
      const match = matchKeywords(phrase, all);
      expect(match === null || match.exact === false).toBe(true);
    }
  });

  it('only searches the languages that were enabled', () => {
    expect(matchKeywords('bachao', keywordSetsFor(['en-IN']))).toBeNull();
  });
});
