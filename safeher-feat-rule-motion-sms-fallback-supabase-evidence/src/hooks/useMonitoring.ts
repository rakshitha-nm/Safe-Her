import { useCallback } from 'react';

import { useAuthStore } from '@/store/authStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import { monitoringService } from '@/features/threat/monitoringService';
import { notifyThreatDetected } from '@/features/notifications/localNotifications';
import { triggerTypeFor } from '@/features/threat/fusionEngine';
import { useSafetyStore } from '@/store/safetyStore';
import { useSettingsStore } from '@/store/settingsStore';
import type { ThreatAssessment } from '@/types/threat';

/**
 * Connects threat assessments to the emergency state machine.
 *
 * The machine decides what an assessment means; this hook only relays. Keeping
 * that boundary means the escalation rules stay testable without React.
 */
/**
 * How long after a countdown starts before a further voice detection counts as a
 * genuine repeat.
 *
 * Interim results mean a single utterance emits several predictions in quick
 * succession, and its score lingers for the whole voice-memory window. Without
 * this gap the detection that *started* the countdown would immediately confirm
 * it, and the cancel window would never exist.
 */
const REPEAT_CONFIRM_GAP_MS = 3000;

export function useMonitoring() {
  const settings = useSettingsStore((s) => s.settings);
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const monitoring = useSafetyStore((s) => s.monitoring);
  const starting = useSafetyStore((s) => s.starting);
  const capability = useSafetyStore((s) => s.capability);
  const assessment = useSafetyStore((s) => s.assessment);
  const safetyError = useSafetyStore((s) => s.error);
  const startSafety = useSafetyStore((s) => s.start);
  const stopSafety = useSafetyStore((s) => s.stop);
  const dispatch = useEmergencyStore((s) => s.dispatch);

  const onAssessment = useCallback(
    (next: ThreatAssessment) => {
      if (!uid) return;

      if (next.level === 'EMERGENCY' || next.level === 'HIGH_RISK') {
        const state = useEmergencyStore.getState();
        const { phase, verificationStartedAt } = state.machine;

        // Repeating a distress keyword while the countdown runs is the user
        // answering it. Rather than starting a second emergency — the machine
        // would refuse anyway — the existing countdown is ended immediately.
        if (phase === 'VERIFYING') {
          const voiceAt = monitoringService.lastVoiceAt;
          const isRepeat =
            voiceAt !== null &&
            verificationStartedAt !== null &&
            voiceAt - verificationStartedAt > REPEAT_CONFIRM_GAP_MS;

          if (isRepeat) dispatch({ type: 'VERIFY_CONFIRMED' });
          return;
        }

        // Already in an emergency: never open a second one. If messages are
        // still sitting in their send delay, a repeated call for help means send
        // them now rather than waiting the delay out.
        if (phase === 'EMERGENCY' || phase === 'NOTIFIED') {
          if (state.alert.status === 'scheduled') void state.sendAlertNow();
          return;
        }

        void notifyThreatDetected(settings.verificationSeconds);
        dispatch({
          type: 'THREAT_HIGH',
          scores: {
            motion: next.contributions.motion > 0 ? next.contributions.motion : null,
            voice: next.contributions.voice > 0 ? next.contributions.voice : null,
            threat: next.score,
          },
          reasons: next.reasons,
          triggerType: triggerTypeFor(next),
          verificationSeconds: settings.verificationSeconds,
          now: Date.now(),
        });
      } else if (next.level === 'SUSPICIOUS') {
        dispatch({
          type: 'THREAT_SUSPICIOUS',
          scores: { motion: null, voice: null, threat: next.score },
          reasons: next.reasons,
        });
      } else {
        dispatch({ type: 'THREAT_CLEARED' });
      }
    },
    [uid, dispatch, settings.verificationSeconds]
  );

  const start = useCallback(async () => {
    dispatch({ type: 'START_MONITORING' });
    await startSafety(settings, onAssessment);
  }, [dispatch, startSafety, settings, onAssessment]);

  /**
   * Resumes monitoring at launch because the user had it on last time.
   *
   * Silent: it starts only the detectors whose permissions are already granted
   * and raises no dialogs. A permission prompt appearing unprompted the moment
   * the app opens is the pattern users deny, and on Android a denial sticks.
   */
  const resume = useCallback(async () => {
    dispatch({ type: 'START_MONITORING' });
    await startSafety(settings, onAssessment, { silent: true, remember: false });
  }, [dispatch, startSafety, settings, onAssessment]);

  const stop = useCallback(async () => {
    await stopSafety();
    dispatch({ type: 'STOP_MONITORING' });
  }, [stopSafety, dispatch]);

  return { monitoring, starting, capability, assessment, safetyError, start, stop, resume };
}
