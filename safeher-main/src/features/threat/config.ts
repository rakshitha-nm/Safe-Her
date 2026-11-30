import type { FusionConfig } from '@/types/threat';

/**
 * Fusion configuration.
 *
 * **These thresholds are not validated.** They are starting values chosen to be
 * conservative, and they live here — rather than inline — precisely so they can
 * be tuned against measured false-positive rates in Phase 9 and reported with
 * the data that justified them. Any number here presented as scientifically
 * derived would be a fabrication.
 */
export const DEFAULT_FUSION_CONFIG: FusionConfig = {
  // Voice is weighted above motion because a spoken distress keyword is a
  // deliberate act, whereas abnormal motion has many innocent causes.
  weights: { motion: 0.4, voice: 0.5, context: 0.1 },
  thresholds: { suspicious: 0.45, highRisk: 0.65, emergency: 0.8 },
  minModalitiesForEscalation: 2,
  voiceKeywordTriggersAlone: true,
  modalityFloor: 0.35,
};
