import {
  ASSUMED_CONFIDENCE,
  effectiveConfidence,
  hasReportedConfidence,
  voiceScore,
} from '@/features/voice/scoring';
import { DEFAULT_FUSION_CONFIG } from '@/features/threat/config';

describe('recogniser confidence', () => {
  // The bug this whole module exists to prevent: Android supplies 0.0 when it
  // has no confidence value, which multiplied every real detection to zero.
  // Voice detection appeared to work on the diagnostics screen and never fired.
  it('treats a reported 0 as "not reported", not as certainty of nothing', () => {
    expect(hasReportedConfidence(0)).toBe(false);
    expect(effectiveConfidence(0)).toBe(ASSUMED_CONFIDENCE);
    expect(voiceScore(1, 0)).toBe(ASSUMED_CONFIDENCE);
  });

  it('treats -1 the same way', () => {
    expect(hasReportedConfidence(-1)).toBe(false);
    expect(voiceScore(1, -1)).toBe(ASSUMED_CONFIDENCE);
  });

  it('handles NaN and Infinity without producing a broken score', () => {
    expect(voiceScore(1, NaN)).toBe(ASSUMED_CONFIDENCE);
    expect(voiceScore(1, Infinity)).toBe(ASSUMED_CONFIDENCE);
  });

  it('uses a genuine confidence when the recogniser supplies one', () => {
    expect(hasReportedConfidence(0.9)).toBe(true);
    expect(voiceScore(1, 0.9)).toBeCloseTo(0.9, 6);
    expect(voiceScore(1, 0.5)).toBeCloseTo(0.5, 6);
  });

  it('clamps a confidence above 1', () => {
    expect(voiceScore(1, 2)).toBe(1);
  });

  it('scales a tolerated match below a verbatim one', () => {
    expect(voiceScore(0.75, 0)).toBeLessThan(voiceScore(1, 0));
  });

  it('never leaves the 0..1 range', () => {
    for (const match of [0, 0.5, 0.75, 1]) {
      for (const reported of [-1, 0, 0.3, 1, 5, NaN]) {
        const score = voiceScore(match, reported);
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('scores clear the fusion floor', () => {
  const { modalityFloor } = DEFAULT_FUSION_CONFIG;

  // The regression test that matters: a verbatim keyword on a device that
  // reports no confidence must still count as evidence.
  it('a verbatim keyword with no reported confidence still counts', () => {
    expect(voiceScore(1, 0)).toBeGreaterThan(modalityFloor);
  });

  it('a tolerated keyword with no reported confidence still counts', () => {
    expect(voiceScore(0.75, 0)).toBeGreaterThan(modalityFloor);
  });

  it('a genuinely low recogniser confidence is correctly discarded', () => {
    expect(voiceScore(1, 0.2)).toBeLessThan(modalityFloor);
  });
});
