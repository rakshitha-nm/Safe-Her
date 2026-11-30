/**
 * Turns a keyword match plus the recogniser's own confidence into a voice score.
 *
 * Pure and free of native imports so the arithmetic can be tested directly —
 * this is where a silent, total failure lived once already.
 */

/**
 * Used when the recogniser reports no confidence of its own.
 *
 * Android's `SpeechRecognizer` supplies a confidence value only sometimes: it is
 * absent for interim results, and many recognisers never populate it at all.
 * When absent it arrives as **0.0** (or -1 on some devices), which is
 * indistinguishable from "certainly not this" if taken at face value.
 *
 * Treating a missing value as 0 multiplied every real detection down to zero, so
 * voice detection silently never fired while still *appearing* to work on the
 * diagnostics screen. Assuming a neutral 0.8 keeps real detections alive without
 * inventing certainty the recogniser never claimed.
 */
export const ASSUMED_CONFIDENCE = 0.8;

/** True when the recogniser supplied a usable confidence value. */
export function hasReportedConfidence(confidence: number): boolean {
  return Number.isFinite(confidence) && confidence > 0;
}

export function effectiveConfidence(reported: number): number {
  return hasReportedConfidence(reported) ? Math.min(1, reported) : ASSUMED_CONFIDENCE;
}

/**
 * `matchConfidence` is how well the transcript matched a keyword (1 for a
 * verbatim match, lower for a tolerated one); `reportedConfidence` is what the
 * recogniser said about the transcript itself.
 */
export function voiceScore(matchConfidence: number, reportedConfidence: number): number {
  const score = matchConfidence * effectiveConfidence(reportedConfidence);
  return Math.min(1, Math.max(0, score));
}
