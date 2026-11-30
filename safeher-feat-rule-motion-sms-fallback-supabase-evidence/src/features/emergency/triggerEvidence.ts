import type { VoicePrediction } from '@/features/voice/types';
import type { TriggerType } from '@/types/emergency';

export interface VoiceEvidence {
  detectedKeyword: string | null;
  detectedLanguage: string | null;
}

const NONE: VoiceEvidence = { detectedKeyword: null, detectedLanguage: null };

/**
 * The distress word behind an emergency, for the event record.
 *
 * Voice-triggered emergencies used to be saved with no keyword at all: nothing
 * passed it from the detector to the event, so the record said "voice" without
 * saying what was heard — the one detail an evaluation of false alarms needs.
 *
 * Only the keyword and its language are kept. The transcript never is.
 *
 * Attached only when voice actually contributed. A motion-only or manual event
 * never inherits a word left over from earlier listening, and the detector's
 * memory is already cleared when monitoring stops or a countdown is cancelled.
 */
export function voiceEvidence(
  triggerType: TriggerType,
  voice: VoicePrediction | null
): VoiceEvidence {
  if (triggerType !== 'VOICE' && triggerType !== 'MULTIMODAL') return NONE;
  if (!voice || !voice.detected || !voice.keyword) return NONE;
  return { detectedKeyword: voice.keyword, detectedLanguage: voice.language };
}
