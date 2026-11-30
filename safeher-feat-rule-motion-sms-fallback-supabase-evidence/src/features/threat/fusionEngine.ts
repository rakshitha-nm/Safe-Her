import type { MotionPrediction } from '@/ml/motion/types';
import type { VoicePrediction } from '@/features/voice/types';
import type { TriggerType } from '@/types/emergency';
import type { ContextSignals, FusionConfig, ThreatAssessment, ThreatLevel } from '@/types/threat';

/**
 * Multimodal threat fusion.
 *
 * A pure function of its arguments: no clock reads, no store access, no I/O.
 * That is why `ContextSignals` carries the hour rather than the engine calling
 * `Date.now()` — it makes every case reachable from a test table.
 *
 * The rule that matters most: **no single modality can reach EMERGENCY.** A
 * single signal can at most start the cancellable verification countdown
 * (HIGH_RISK), and only a verbatim keyword or a motion class listed in
 * `motionLabelsTriggeringAlone` may do even that. Only a manual SOS bypasses this, and it does
 * so by not going through this engine at all.
 */
export interface ThreatInputs {
  motion: MotionPrediction | null;
  voice: VoicePrediction | null;
  context: ContextSignals;
}

/** Night hours carry a small weight. Deliberately mild — being out late is normal. */
function contextScore(context: ContextSignals): { score: number; reason: string | null } {
  const isNight = context.hourOfDay >= 22 || context.hourOfDay < 5;
  if (isNight) return { score: 0.6, reason: 'Late at night' };
  return { score: 0.2, reason: null };
}

function motionContribution(motion: MotionPrediction | null): { score: number; reason: string | null } {
  if (!motion || motion.label === 'NORMAL') return { score: 0, reason: null };

  const readable: Record<string, string> = {
    FALL: 'Possible fall detected',
    SUDDEN_MOVEMENT: 'Sudden movement detected',
    STRUGGLE_LIKE: 'Struggle-like movement detected',
    ABNORMAL: 'Violent shaking detected',
  };
  return { score: motion.score, reason: readable[motion.label] ?? 'Unusual movement detected' };
}

function voiceContribution(voice: VoicePrediction | null): { score: number; reason: string | null } {
  if (!voice || !voice.detected || !voice.keyword) return { score: 0, reason: null };
  return { score: voice.score, reason: `Heard "${voice.keyword}"` };
}

function levelFor(
  score: number,
  config: FusionConfig,
  activeModalities: number,
  deliberateKeyword: boolean,
  motionAlone: boolean
): ThreatLevel {
  const { suspicious, highRisk, emergency } = config.thresholds;

  if (score < suspicious) return 'NORMAL';

  // A single *model inference* can raise suspicion but must never escalate on
  // its own — a classifier can be confidently wrong. A verbatim distress keyword
  // is exempt, because it is a deliberate human act rather than an inference,
  // and it still has to survive the verification countdown.
  const corroborated = activeModalities >= config.minModalitiesForEscalation;
  const deliberate = (deliberateKeyword && config.voiceKeywordTriggersAlone) || motionAlone;

  if (!corroborated && !deliberate) return 'SUSPICIOUS';

  // A verbatim keyword on its own starts the countdown, but is capped at
  // HIGH_RISK: one signal is enough to ask "are you safe?", not enough to claim
  // the certainty that EMERGENCY implies. Only corroborated evidence reaches it.
  if (score >= emergency && corroborated) return 'EMERGENCY';
  if (score >= highRisk) return 'HIGH_RISK';
  return 'SUSPICIOUS';
}

export function assess(inputs: ThreatInputs, config: FusionConfig): ThreatAssessment {
  const motion = motionContribution(inputs.motion);
  const voice = voiceContribution(inputs.voice);
  const context = contextScore(inputs.context);

  // Only modalities that clear the floor count as evidence. A 0.1 motion score
  // is noise; letting it accumulate would let two non-signals become a signal.
  const motionActive = motion.score >= config.modalityFloor;
  const voiceActive = voice.score >= config.modalityFloor;
  const activeModalities = (motionActive ? 1 : 0) + (voiceActive ? 1 : 0);

  // Only a verbatim match counts as deliberate. A keyword accepted with one
  // character of tolerance is still a guess, and guesses do not get to skip the
  // two-modality rule.
  // A supporting phrase ("stop", "ayyo") is everyday speech out of context, so
  // even verbatim it is evidence rather than a deliberate call for help.
  const deliberateKeyword =
    voiceActive && (inputs.voice?.exact ?? false) && !(inputs.voice?.supporting ?? false);

  const motionAlone =
    motionActive &&
    inputs.motion !== null &&
    config.motionLabelsTriggeringAlone.includes(inputs.motion.label);

  const contributions = {
    motion: motionActive ? motion.score * config.weights.motion : 0,
    voice: voiceActive ? voice.score * config.weights.voice : 0,
    // Context is a modifier, never evidence on its own: with no sensor signal
    // it contributes nothing, so a quiet night cannot drift into SUSPICIOUS.
    context: activeModalities > 0 ? context.score * config.weights.context : 0,
  };

  const totalWeight =
    (motionActive ? config.weights.motion : 0) +
    (voiceActive ? config.weights.voice : 0) +
    (activeModalities > 0 ? config.weights.context : 0);

  const score =
    totalWeight > 0
      ? (contributions.motion + contributions.voice + contributions.context) / totalWeight
      : 0;

  const reasons: string[] = [];
  if (motionActive && motion.reason) reasons.push(motion.reason);
  if (voiceActive && voice.reason) reasons.push(voice.reason);
  if (activeModalities > 0 && context.reason) reasons.push(context.reason);

  return {
    score,
    level: levelFor(score, config, activeModalities, deliberateKeyword, motionAlone),
    reasons,
    contributions,
    activeModalities,
  };
}

/**
 * Which modality to credit for an emergency.
 *
 * Recorded on the event so an evaluation can separate motion false positives
 * from voice ones — with a single "AUTOMATIC" label they are indistinguishable
 * after the fact.
 */
export function triggerTypeFor(assessment: ThreatAssessment): TriggerType {
  const motion = assessment.contributions.motion > 0;
  const voice = assessment.contributions.voice > 0;
  if (motion && voice) return 'MULTIMODAL';
  if (voice) return 'VOICE';
  return 'MOTION';
}
