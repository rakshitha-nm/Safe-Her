import type { MotionClass } from '@/ml/motion/types';

export type ThreatLevel = 'NORMAL' | 'SUSPICIOUS' | 'HIGH_RISK' | 'EMERGENCY';

/** Non-sensor context. Passed in rather than read, so fusion stays pure. */
export interface ContextSignals {
  /** 0–23, local time. Used only as a mild weight, never as a trigger. */
  hourOfDay: number;
  /** True when the user has at least one contact who would be alerted. */
  hasEmergencyContacts: boolean;
}

export interface FusionConfig {
  weights: { motion: number; voice: number; context: number };
  thresholds: { suspicious: number; highRisk: number; emergency: number };
  /**
   * Minimum number of independent modalities that must contribute before the
   * score can escalate past SUSPICIOUS. Applies to model inferences.
   */
  minModalitiesForEscalation: number;
  /**
   * Whether a verbatim distress keyword may escalate on its own.
   *
   * The two-modality rule exists because a classifier can be confidently wrong.
   * A person deliberately saying "save me" is not a classifier inference — it is
   * closer to pressing the SOS button with their voice. It still goes through
   * the verification countdown, so a misheard word is cancellable.
   */
  voiceKeywordTriggersAlone: boolean;
  /**
   * Motion classes that may start the verification countdown without a second
   * modality. Capped at HIGH_RISK, like a lone keyword: one signal is enough to
   * ask "are you safe?", never enough for EMERGENCY. Empty restores the strict
   * two-modality rule for motion.
   */
  motionLabelsTriggeringAlone: MotionClass[];
  /** Ignore a modality scoring below this — it is noise, not evidence. */
  modalityFloor: number;
}

export interface ThreatAssessment {
  score: number;
  level: ThreatLevel;
  /** Shown verbatim on the verification screen. */
  reasons: string[];
  contributions: { motion: number; voice: number; context: number };
  /** How many modalities cleared the floor. */
  activeModalities: number;
}
