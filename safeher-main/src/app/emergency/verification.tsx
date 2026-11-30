import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { verificationRemaining } from '@/features/emergency/machine';
import { voiceEvidence } from '@/features/emergency/triggerEvidence';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { monitoringService } from '@/features/threat/monitoringService';
import { modelManager } from '@/features/ml/modelManager';
import { useEmergencyStore } from '@/store/emergencyStore';
import { radius, spacing, typography } from '@/theme/tokens';

const TICK_MS = 250;

/**
 * Verification countdown.
 *
 * The remaining time is recomputed from the machine's `verificationStartedAt` on
 * every tick rather than decremented. A decrementing counter would silently
 * freeze while the app is suspended, and an alert that should have fired would
 * simply never arrive.
 */
export default function VerificationScreen() {
  const c = useTheme();
  const machine = useEmergencyStore((s) => s.machine);
  const trigger = useEmergencyStore((s) => s.trigger);
  const dispatch = useEmergencyStore((s) => s.dispatch);
  const uid = useAuthStore((s) => s.user?.uid ?? null);

  const [remaining, setRemaining] = useState(() => verificationRemaining(machine, Date.now()));
  const escalated = useRef(false);

  useEffect(() => {
    if (machine.phase !== 'VERIFYING') return;

    async function escalate() {
      if (escalated.current || !uid) return;
      escalated.current = true;
      const motion = monitoringService.currentMotion;
      const triggerType = machine.triggerType ?? 'MOTION';
      const event = await trigger({
        userId: uid,
        triggerType,
        triggerReasons: machine.triggerReasons,
        scores: machine.scores,
        predictedAction: motion?.label ?? null,
        predictedConfidence: motion?.score ?? null,
        modelVersion: motion ? modelManager.getModelVersion() : null,
        ...voiceEvidence(triggerType, monitoringService.lastVoicePrediction),
      });
      // A failed trigger must not leave the machine in VERIFYING: the deadline
      // is already past, so it would sit there and every later detection would
      // land on a countdown showing zero. Releasing it also lets the next
      // detection try again.
      if (!event) {
        escalated.current = false;
        dispatch({ type: 'VERIFY_CANCELLED' });
      }
      router.replace(event ? '/emergency/active' : '/');
    }

    function check() {
      const left = verificationRemaining(useEmergencyStore.getState().machine, Date.now());
      setRemaining(left);
      if (left <= 0) void escalate();
    }

    check();
    const timer = setInterval(check, TICK_MS);
    // Re-check immediately on resume: the deadline may have passed while the app
    // was suspended and no timer was running.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [machine.phase, machine.triggerReasons, machine.scores, machine.triggerType, uid, trigger, dispatch]);

  /**
   * The hardware back button dismisses this screen without going through
   * `cancel`, and nothing else clears VERIFYING. Left alone the machine stayed
   * there with an expired deadline, which is what made the next spoken trigger
   * open a countdown frozen at zero. Escalation replaces this screen too, so
   * that path is excluded by the ref.
   */
  useEffect(() => {
    return () => {
      if (escalated.current) return;
      const store = useEmergencyStore.getState();
      if (store.machine.phase === 'VERIFYING') store.dispatch({ type: 'VERIFY_CANCELLED' });
    };
  }, []);

  function cancel() {
    // Order matters: quieten detection *before* changing phase, so the tick
    // that lands between the two cannot re-escalate on the evidence the user
    // has just dismissed.
    monitoringService.suppressAfterCancel();
    dispatch({ type: 'VERIFY_CANCELLED' });
    router.replace('/');
  }

  async function escalateNow() {
    if (escalated.current || !uid) return;
    escalated.current = true;
    const motion = monitoringService.currentMotion;
    const triggerType = machine.triggerType ?? 'MOTION';
    const event = await trigger({
      userId: uid,
      triggerType,
      triggerReasons: machine.triggerReasons,
      scores: machine.scores,
      predictedAction: motion?.label ?? null,
      predictedConfidence: motion?.score ?? null,
      modelVersion: motion ? modelManager.getModelVersion() : null,
      ...voiceEvidence(triggerType, monitoringService.lastVoicePrediction),
    });
    if (!event) {
      escalated.current = false;
      dispatch({ type: 'VERIFY_CANCELLED' });
    }
    router.replace(event ? '/emergency/active' : '/');
  }

  const total = machine.verificationSeconds;
  const progress = total > 0 ? remaining / total : 0;

  return (
    <Screen>
      <View style={styles.wrap}>
        <View style={styles.top}>
          <Text style={[styles.label, { color: c.caution }]}>POSSIBLE EMERGENCY DETECTED</Text>
          <Text style={[styles.question, { color: c.ink }]}>Are you safe?</Text>
        </View>

        <View style={styles.countdownBlock}>
          <Text style={[styles.countdown, { color: c.critical }]}>{remaining}</Text>
          <Text style={[styles.countdownUnit, { color: c.inkMuted }]}>seconds</Text>
          <View style={[styles.track, { backgroundColor: c.surfaceAlt }]}>
            <View
              style={[
                styles.fill,
                { backgroundColor: c.critical, width: `${Math.max(0, progress) * 100}%` },
              ]}
            />
          </View>
        </View>

        {machine.triggerReasons.length > 0 ? (
          <View style={[styles.reasons, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text style={[styles.reasonsLabel, { color: c.inkMuted }]}>WHY THIS TRIGGERED</Text>
            {machine.triggerReasons.map((reason) => (
              <Text key={reason} style={[styles.reason, { color: c.ink }]}>
                • {reason}
              </Text>
            ))}
          </View>
        ) : null}

        <Text style={[styles.consequence, { color: c.inkMuted }]}>
          If you do not cancel, SafeHer will start an emergency: it will record
          your location and message your trusted contacts.
        </Text>
        <Text style={[styles.consequence, { color: c.caution }]}>
          Say a distress word again to skip the wait and get help now.
        </Text>

        <View style={styles.actions}>
          <Button label="I'm safe — cancel" variant="secondary" large onPress={cancel} />
          <Button label="I need help now" variant="danger" large onPress={escalateNow} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: spacing.lg, justifyContent: 'center' },
  top: { alignItems: 'center', gap: spacing.xs },
  label: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
  question: { fontSize: 30, fontWeight: '700' },
  countdownBlock: { alignItems: 'center', gap: spacing.xs },
  countdown: { fontSize: 84, fontVariant: ['tabular-nums'], fontWeight: '800', lineHeight: 92 },
  countdownUnit: { fontSize: typography.caption.fontSize },
  track: { borderRadius: radius.pill, height: 6, marginTop: spacing.sm, overflow: 'hidden', width: '100%' },
  fill: { height: '100%' },
  reasons: { borderRadius: radius.md, borderWidth: 1, gap: spacing.xs, padding: spacing.lg },
  reasonsLabel: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
  reason: { fontSize: typography.body.fontSize },
  consequence: { fontSize: typography.caption.fontSize, lineHeight: 19, textAlign: 'center' },
  actions: { gap: spacing.md },
});
