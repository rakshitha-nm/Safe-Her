import { DEFAULT_FUSION_CONFIG } from '@/features/threat/config';
import { assess, type ThreatInputs } from '@/features/threat/fusionEngine';
import type { VoicePrediction } from '@/features/voice/types';
import type { MotionClass, MotionPrediction } from '@/ml/motion/types';
import type { ContextSignals } from '@/types/threat';

const DAY: ContextSignals = { hourOfDay: 14, hasEmergencyContacts: true };
const NIGHT: ContextSignals = { hourOfDay: 23, hasEmergencyContacts: true };

function motion(label: MotionClass, score: number): MotionPrediction {
  return {
    label,
    score,
    probabilities: {} as Record<MotionClass, number>,
    windowStart: 0,
    inferenceMs: 1,
  };
}

function voice(score: number, keyword = 'help', exact = true): VoicePrediction {
  return { detected: true, score, keyword, language: 'en-IN', exact, transcript: keyword };
}

/** A keyword accepted with one character of tolerance, not heard verbatim. */
function fuzzyVoice(score: number, keyword = 'help'): VoicePrediction {
  return voice(score, keyword, false);
}

const config = DEFAULT_FUSION_CONFIG;
const inputs = (over: Partial<ThreatInputs>): ThreatInputs => ({
  motion: null,
  voice: null,
  context: DAY,
  ...over,
});

describe('no signal', () => {
  it('scores zero with nothing detected', () => {
    const result = assess(inputs({}), config);
    expect(result.score).toBe(0);
    expect(result.level).toBe('NORMAL');
    expect(result.reasons).toEqual([]);
    expect(result.activeModalities).toBe(0);
  });

  it('stays NORMAL at night with no sensor signal', () => {
    // Context alone must never drift a quiet night into SUSPICIOUS.
    const result = assess(inputs({ context: NIGHT }), config);
    expect(result.score).toBe(0);
    expect(result.level).toBe('NORMAL');
    expect(result.contributions.context).toBe(0);
  });

  it('treats NORMAL motion as no signal', () => {
    const result = assess(inputs({ motion: motion('NORMAL', 0.99) }), config);
    expect(result.activeModalities).toBe(0);
    expect(result.level).toBe('NORMAL');
  });
});

describe('single modality', () => {
  // The central safety property of the whole engine.
  it('never reaches EMERGENCY on motion alone, however confident', () => {
    for (const label of ['FALL', 'STRUGGLE_LIKE', 'SUDDEN_MOVEMENT', 'ABNORMAL'] as const) {
      for (const context of [DAY, NIGHT]) {
        const result = assess(inputs({ motion: motion(label, 1), context }), config);
        expect(result.activeModalities).toBe(1);
        expect(result.level).not.toBe('EMERGENCY');
      }
    }
  });

  // A detected fall, struggle or jolt starts the cancellable countdown alone,
  // capped at HIGH_RISK exactly like a lone keyword.
  it.each([
    ['FALL', 0.9],
    ['STRUGGLE_LIKE', 0.85],
    ['SUDDEN_MOVEMENT', 0.8],
    ['ABNORMAL', 0.85],
  ] as const)('lets %s at the rule score start the countdown alone by day', (label, score) => {
    const result = assess(inputs({ motion: motion(label, score) }), config);
    expect(result.level).toBe('HIGH_RISK');
  });

  it('keeps a label outside motionLabelsTriggeringAlone corroboration-only', () => {
    const narrow = { ...config, motionLabelsTriggeringAlone: ['FALL' as const] };
    expect(assess(inputs({ motion: motion('ABNORMAL', 1) }), narrow).level).toBe('SUSPICIOUS');
  });

  it('restores the two-modality rule for motion when the list is empty', () => {
    const strict = { ...config, motionLabelsTriggeringAlone: [] };
    expect(assess(inputs({ motion: motion('FALL', 1) }), strict).level).toBe('SUSPICIOUS');
  });

  // A verbatim distress keyword is a deliberate act, not a model inference, so
  // it may start the countdown on its own — but it is capped at HIGH_RISK,
  // because one signal cannot justify the certainty EMERGENCY implies.
  it('lets a verbatim keyword start the countdown alone, capped at HIGH_RISK', () => {
    const result = assess(inputs({ voice: voice(1) }), config);
    expect(result.activeModalities).toBe(1);
    expect(result.level).toBe('HIGH_RISK');
    expect(result.level).not.toBe('EMERGENCY');
  });

  it('never reaches EMERGENCY on voice alone, however confident', () => {
    for (const context of [DAY, NIGHT]) {
      expect(assess(inputs({ voice: voice(1), context }), config).level).not.toBe('EMERGENCY');
    }
  });

  // A tolerated match is still a guess, and guesses do not skip the rule.
  it('does not let a fuzzy keyword match escalate alone', () => {
    const result = assess(inputs({ voice: fuzzyVoice(1) }), config);
    expect(result.activeModalities).toBe(1);
    expect(result.level).toBe('SUSPICIOUS');
  });

  it('respects voiceKeywordTriggersAlone being switched off', () => {
    const strict = { ...config, voiceKeywordTriggersAlone: false };
    expect(assess(inputs({ voice: voice(1) }), strict).level).toBe('SUSPICIOUS');
  });

  it('ignores a modality below the noise floor', () => {
    const result = assess(inputs({ motion: motion('ABNORMAL', 0.2) }), config);
    expect(result.activeModalities).toBe(0);
    expect(result.contributions.motion).toBe(0);
    expect(result.level).toBe('NORMAL');
  });

  it('does not let two sub-floor signals add up to a signal', () => {
    const result = assess(
      inputs({ motion: motion('ABNORMAL', 0.3), voice: voice(0.3) }),
      config
    );
    expect(result.activeModalities).toBe(0);
    expect(result.score).toBe(0);
    expect(result.level).toBe('NORMAL');
  });
});

describe('two modalities', () => {
  it('escalates when motion and voice both fire strongly', () => {
    const result = assess(
      inputs({ motion: motion('STRUGGLE_LIKE', 0.82), voice: voice(0.91) }),
      config
    );
    expect(result.activeModalities).toBe(2);
    expect(result.score).toBeGreaterThan(config.thresholds.highRisk);
    expect(['HIGH_RISK', 'EMERGENCY']).toContain(result.level);
  });

  it('reaches EMERGENCY only when both modalities are near-certain', () => {
    const result = assess(
      inputs({ motion: motion('FALL', 0.95), voice: voice(0.95), context: NIGHT }),
      config
    );
    expect(result.level).toBe('EMERGENCY');
  });

  it('stays below EMERGENCY when both are merely moderate', () => {
    const result = assess(
      inputs({ motion: motion('ABNORMAL', 0.5), voice: voice(0.5) }),
      config
    );
    expect(result.level).not.toBe('EMERGENCY');
  });

  it('produces a score between the two modality scores', () => {
    const result = assess(
      inputs({ motion: motion('FALL', 0.6), voice: voice(0.9) }),
      config
    );
    expect(result.score).toBeGreaterThan(0.6);
    expect(result.score).toBeLessThanOrEqual(1);
  });
});

describe('reasons', () => {
  it('explains every contributing modality in plain words', () => {
    const result = assess(
      inputs({ motion: motion('FALL', 0.9), voice: voice(0.9, 'save me'), context: NIGHT }),
      config
    );
    expect(result.reasons).toContain('Possible fall detected');
    expect(result.reasons).toContain('Heard "save me"');
    expect(result.reasons).toContain('Late at night');
  });

  it('names each motion class readably', () => {
    const cases: [MotionClass, string][] = [
      ['FALL', 'Possible fall detected'],
      ['SUDDEN_MOVEMENT', 'Sudden movement detected'],
      ['STRUGGLE_LIKE', 'Struggle-like movement detected'],
      ['ABNORMAL', 'Violent shaking detected'],
    ];
    for (const [label, expected] of cases) {
      expect(assess(inputs({ motion: motion(label, 0.9) }), config).reasons).toContain(expected);
    }
  });

  it('gives no reason for a modality below the floor', () => {
    expect(assess(inputs({ motion: motion('FALL', 0.1) }), config).reasons).toEqual([]);
  });
});

describe('score bounds', () => {
  it('never exceeds 1 or falls below 0 across the input space', () => {
    const labels: MotionClass[] = ['NORMAL', 'FALL', 'SUDDEN_MOVEMENT', 'STRUGGLE_LIKE', 'ABNORMAL'];
    for (const label of labels) {
      for (let m = 0; m <= 1.0001; m += 0.1) {
        for (let v = 0; v <= 1.0001; v += 0.1) {
          for (const context of [DAY, NIGHT]) {
            const result = assess(
              inputs({ motion: motion(label, m), voice: voice(v), context }),
              config
            );
            expect(result.score).toBeGreaterThanOrEqual(0);
            expect(result.score).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });
});

describe('configurability', () => {
  it('honours a raised emergency threshold', () => {
    const strict = { ...config, thresholds: { ...config.thresholds, emergency: 0.99 } };
    const result = assess(
      inputs({ motion: motion('FALL', 0.95), voice: voice(0.95), context: NIGHT }),
      strict
    );
    expect(result.level).not.toBe('EMERGENCY');
  });

  it('honours a raised modality requirement for inference-only evidence', () => {
    const strict = {
      ...config,
      minModalitiesForEscalation: 3,
      voiceKeywordTriggersAlone: false,
      motionLabelsTriggeringAlone: [],
    };
    const result = assess(
      inputs({ motion: motion('FALL', 0.99), voice: voice(0.99) }),
      strict
    );
    expect(result.level).toBe('SUSPICIOUS');
  });
});
