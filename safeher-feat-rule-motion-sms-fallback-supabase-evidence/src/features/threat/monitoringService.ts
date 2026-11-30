import { sensorMonitor } from '@/features/sensors/sensorService';
import { DEFAULT_FUSION_CONFIG } from '@/features/threat/config';
import { assess } from '@/features/threat/fusionEngine';
import type { VoicePrediction } from '@/features/voice/types';
import { voiceModel } from '@/features/voice/voiceModel';
import { modelManager } from '@/features/ml/modelManager';
import {
  INITIAL_SMOOTHER,
  smooth,
  type SmootherState,
} from '@/features/ml/predictionSmoother';
import type { MotionPrediction } from '@/ml/motion/types';
import type { SafetySettings } from '@/types/settings';
import type { ThreatAssessment } from '@/types/threat';
import { INFERENCE_INTERVAL_MS, WINDOW_SIZE } from '@/utils/constants';
import { logger } from '@/utils/logger';

const SCOPE = 'monitoringService';

/**
 * How long a voice detection stays "fresh" enough to fuse with motion.
 *
 * Without this, a keyword heard a minute ago would combine with unrelated
 * movement now and manufacture a two-modality escalation from two unrelated
 * events.
 */
const VOICE_MEMORY_MS = 8_000;

/**
 * How long an accepted motion detection stays fresh enough to fuse.
 *
 * The same reasoning as VOICE_MEMORY_MS: without it, a jolt accepted minutes
 * ago would still be combined with whatever is heard now.
 */
const MOTION_MEMORY_MS = 10_000;

/**
 * How long detection stays quiet after the user cancels a countdown.
 *
 * A cancel is information, not just a dismissal: the user has said this was a
 * false alarm. Without a quiet period the evidence that triggered it is still
 * inside its memory window, so the very next tick re-triggers on the same
 * utterance — the user cancels, it reappears, and they have to cancel again for
 * as long as the evidence lingers.
 *
 * Comfortably longer than VOICE_MEMORY_MS so the original detection has fully
 * aged out, while still short enough that a genuinely new emergency seconds
 * later is not missed.
 */
const POST_CANCEL_QUIET_MS = 20_000;

/**
 * Quiet period after detection is resumed (e.g. leaving the training screen).
 *
 * Longer than the rule detector's 3 s window, so the last staged fall or
 * struggle still sitting in the sensor buffer cannot trigger an alert.
 */
const POST_RESUME_QUIET_MS = 5_000;

export interface MonitoringCapability {
  motionAvailable: boolean;
  voiceAvailable: boolean;
  motionReason: string | null;
  voiceReason: string | null;
  /** Automatic escalation needs two modalities; below that only SOS can fire. */
  canEscalateAutomatically: boolean;
}

/** Everything the debug screen needs to explain what the model is doing. */
export interface InferenceSnapshot {
  prediction: MotionPrediction | null;
  smoother: SmootherState;
  /** Why the last prediction did or did not count. */
  reason: string;
  acceptedLabel: string | null;
  acceptedConfidence: number | null;
  modelVersion: string;
  averageInferenceMs: number;
}

export interface MonitoringCallbacks {
  onAssessment: (assessment: ThreatAssessment) => void;
  onCapability: (capability: MonitoringCapability) => void;
  onError: (message: string) => void;
  onInference?: (snapshot: InferenceSnapshot) => void;
}

/**
 * Ties sensors, voice and fusion together.
 *
 * Inference runs on a fixed interval rather than per sample: activities last
 * far longer than 20 ms, so classifying at 50 Hz would burn battery for no gain.
 */
class MonitoringService {
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeVoice: (() => void) | null = null;
  private unsubscribeVoiceError: (() => void) | null = null;

  private lastVoice: { prediction: VoicePrediction; at: number } | null = null;
  private lastMotion: MotionPrediction | null = null;
  private callbacks: MonitoringCallbacks | null = null;

  // Raw predictions never reach fusion. Only a smoothed, repeated detection
  // does — see features/ml/predictionSmoother.ts.
  private smoother: SmootherState = INITIAL_SMOOTHER;
  private acceptedMotion: MotionPrediction | null = null;
  private acceptedMotionAt = 0;
  private quietUntil = 0;
  /** Reasons detection is paused, e.g. 'training'. Paused while non-empty. */
  private pauses = new Set<string>();

  get isRunning(): boolean {
    return this.running;
  }

  /**
   * @param silent True when resuming automatically at launch — suppresses
   *               permission prompts, which must never appear unprompted.
   */
  async start(
    settings: SafetySettings,
    callbacks: MonitoringCallbacks,
    silent = false
  ): Promise<boolean> {
    if (this.running) return true;
    this.callbacks = callbacks;
    this.lastVoice = null;
    this.lastMotion = null;
    this.smoother = INITIAL_SMOOTHER;
    this.acceptedMotion = null;
    this.quietUntil = 0;

    const capability = await this.begin(settings, silent);
    callbacks.onCapability(capability);

    if (!capability.motionAvailable && !capability.voiceAvailable) {
      await this.stop();
      return false;
    }

    this.running = true;
    this.timer = setInterval(() => void this.tick(settings), INFERENCE_INTERVAL_MS);
    return true;
  }

  private async begin(
    settings: SafetySettings,
    silent: boolean
  ): Promise<MonitoringCapability> {
    let motionAvailable = false;
    let motionReason: string | null = null;

    if (settings.motionDetectionEnabled) {
      await modelManager.loadModel();
      if (modelManager.isLoaded) {
        motionAvailable = await sensorMonitor.start(SCOPE);
        if (!motionAvailable) motionReason = 'No accelerometer is available on this device.';
      } else {
        motionReason = modelManager.validateModel();
      }
    } else {
      motionReason = 'Motion detection is switched off in settings.';
    }

    let voiceAvailable = false;
    let voiceReason: string | null = null;

    if (settings.voiceDetectionEnabled) {
      const availability = await voiceModel.probe();
      if (!availability.recognitionAvailable) {
        voiceReason = availability.blockedReason;
      } else {
        this.unsubscribeVoice = voiceModel.subscribe((prediction) => {
          this.lastVoice = { prediction, at: Date.now() };
        });
        this.unsubscribeVoiceError = voiceModel.onError((message) => {
          this.callbacks?.onError(message);
        });
        await voiceModel.start({
          languages: settings.voiceLanguages,
          preferOnDevice: true,
          requestPermissionIfNeeded: !silent,
        });
        voiceAvailable = voiceModel.isListening;
        if (!voiceAvailable) voiceReason = 'Could not start listening.';
      }
    } else {
      voiceReason = 'Voice detection is switched off in settings.';
    }

    return {
      motionAvailable,
      voiceAvailable,
      motionReason,
      voiceReason,
      // A verbatim distress keyword can start the verification countdown alone,
      // and so can a fall, struggle or sudden jolt when the fusion config lists
      // it in motionLabelsTriggeringAlone.
      canEscalateAutomatically:
        voiceAvailable ||
        (motionAvailable && DEFAULT_FUSION_CONFIG.motionLabelsTriggeringAlone.length > 0),
    };
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.unsubscribeVoice?.();
    this.unsubscribeVoiceError?.();
    this.unsubscribeVoice = null;
    this.unsubscribeVoiceError = null;
    sensorMonitor.stop(SCOPE);
    await voiceModel.stop();
    this.lastVoice = null;
    this.lastMotion = null;
  }

  private async tick(settings: SafetySettings): Promise<void> {
    if (!this.running || !this.callbacks) return;

    // While paused nothing is classified or fused: staged falls and struggles
    // recorded for training must never start an emergency.
    if (this.isPaused) return;

    if (settings.motionDetectionEnabled && modelManager.isLoaded) {
      // The rules slice the buffer by time themselves; the trained model needs
      // exactly the window it was trained on.
      const window = modelManager.usesRules
        ? sensorMonitor.buffer.toArray()
        : sensorMonitor.buffer.lastWindow(WINDOW_SIZE);
      if (window && window.length > 0) {
        const prediction = await modelManager.predict(window);
        this.lastMotion = prediction;

        if (prediction) {
          const result = smooth(this.smoother, prediction, modelManager.smoothing, Date.now());
          this.smoother = result.state;

          // Only an accepted detection is handed to fusion. Everything else is
          // reported to the debug screen and otherwise discarded.
          if (result.accepted) {
            this.acceptedMotion = {
              ...prediction,
              label: result.accepted.label,
              score: result.accepted.confidence,
            };
            this.acceptedMotionAt = Date.now();
            logger.info(
              SCOPE,
              `Accepted ${result.accepted.label} after ${result.accepted.consecutive} predictions`
            );
          }

          this.callbacks.onInference?.({
            prediction,
            smoother: this.smoother,
            reason: result.reason,
            acceptedLabel: this.acceptedMotion?.label ?? null,
            acceptedConfidence: this.acceptedMotion?.score ?? null,
            modelVersion: modelManager.getModelVersion(),
            averageInferenceMs: modelManager.averageInferenceMs,
          });
        }
      }
    }

    // During the post-cancel quiet period the pipeline keeps running — the
    // debug screen still shows live predictions — but nothing is fed to fusion,
    // so a countdown the user just dismissed cannot immediately return.
    const quiet = Date.now() < this.quietUntil;

    const voice =
      !quiet && this.lastVoice && Date.now() - this.lastVoice.at <= VOICE_MEMORY_MS
        ? this.lastVoice.prediction
        : null;

    const motion =
      !quiet && this.acceptedMotion && Date.now() - this.acceptedMotionAt <= MOTION_MEMORY_MS
        ? this.acceptedMotion
        : null;

    const assessment = assess(
      {
        motion,
        voice,
        context: {
          hourOfDay: new Date().getHours(),
          hasEmergencyContacts: true,
        },
      },
      DEFAULT_FUSION_CONFIG
    );

    this.callbacks.onAssessment(assessment);
  }

  /**
   * When the most recent voice detection arrived.
   *
   * Needed to tell a genuinely repeated shout from the echoes of a single one:
   * with interim results enabled, one utterance emits several predictions, and
   * its score lingers for the whole voice-memory window.
   */
  get lastVoiceAt(): number | null {
    return this.lastVoice?.at ?? null;
  }

  /**
   * The most recent keyword detection, for recording on an emergency event.
   *
   * Deliberately not limited to the fusion memory window: a countdown outlasts
   * it, so by the time the emergency is confirmed the word that started it has
   * aged out of fusion but is still the right thing to record. It is cleared
   * when monitoring stops or a countdown is cancelled, so it cannot leak into an
   * unrelated emergency.
   */
  get lastVoicePrediction(): VoicePrediction | null {
    return this.lastVoice?.prediction ?? null;
  }

  /** The accepted detection, if any, for attaching to an emergency event. */
  get currentMotion(): MotionPrediction | null {
    return this.acceptedMotion;
  }

  /** Clears an accepted detection once it has been acted on or cancelled. */
  clearAcceptedMotion(): void {
    this.acceptedMotion = null;
  }

  /**
   * Called when the user cancels a countdown.
   *
   * Discards the evidence that caused it and stays quiet for a short while.
   * Without this, cancelling does nothing useful: the same lingering detection
   * re-triggers on the next tick, and the user has to cancel repeatedly until
   * the evidence expires on its own.
   */
  suppressAfterCancel(): void {
    this.lastVoice = null;
    this.lastMotion = null;
    this.acceptedMotion = null;
    this.smoother = INITIAL_SMOOTHER;
    this.quietUntil = Date.now() + POST_CANCEL_QUIET_MS;
    logger.info(SCOPE, `Detection quiet for ${POST_CANCEL_QUIET_MS / 1000}s after cancel`);
  }

  get isPaused(): boolean {
    return this.pauses.size > 0;
  }

  /**
   * Stops automatic detection until `resume(reason)` is called. Sensors and
   * voice keep running, so resuming is instant; only fusion is skipped. The
   * manual SOS button is unaffected — it never goes through this service.
   */
  pause(reason: string): void {
    this.pauses.add(reason);
    logger.info(SCOPE, `Detection paused (${reason})`);
  }

  resume(reason: string): void {
    if (!this.pauses.delete(reason) || this.isPaused) return;
    // Forget anything observed while paused, and stay quiet until the sensor
    // buffer no longer holds the paused-period movement.
    this.lastVoice = null;
    this.lastMotion = null;
    this.acceptedMotion = null;
    this.smoother = INITIAL_SMOOTHER;
    this.quietUntil = Math.max(this.quietUntil, Date.now() + POST_RESUME_QUIET_MS);
    logger.info(SCOPE, `Detection resumed (${reason})`);
  }

  /** Seconds left of the post-cancel quiet period, for the UI. */
  quietRemainingMs(now = Date.now()): number {
    return Math.max(0, this.quietUntil - now);
  }
}

export const monitoringService = new MonitoringService();
