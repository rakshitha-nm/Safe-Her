import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { modelManager, type ModelInfo } from '@/features/ml/modelManager';
import {
  cooldownRemainingMs,
  requiredFor,
  streakProgress,
} from '@/features/ml/predictionSmoother';
import { sensorMonitor } from '@/features/sensors/sensorService';
import { useMonitoring } from '@/hooks/useMonitoring';
import { useTheme } from '@/hooks/useTheme';
import { useSafetyStore } from '@/store/safetyStore';
import { radius, spacing, typography } from '@/theme/tokens';

const REFRESH_MS = 250;

/**
 * Developer view of the inference pipeline.
 *
 * Reachable only from Settings → Diagnostics, never from the main flow: it shows
 * raw model output, which is exactly the internal detail the rest of the app is
 * careful not to present as fact.
 */
export default function InferenceDebugScreen() {
  const c = useTheme();
  const { monitoring, starting, capability, assessment, start, stop } = useMonitoring();
  const inference = useSafetyStore((s) => s.inference);

  const [model, setModel] = useState<ModelInfo | null>(null);
  const [sensors, setSensors] = useState({ accelerometer: false, gyroscope: false });
  // Reading the clock during render is impure. The repaint timer carries it.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void modelManager.loadModel().then(() => setModel(modelManager.getModelInfo()));
    void sensorMonitor.checkAvailability().then(setSensors);
  }, []);

  // Cooldown and streak are time-derived, so the view repaints on a timer.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const smoother = inference?.smoother;
  const smoothing = modelManager.smoothing;
  const progress = smoother ? streakProgress(smoother, smoothing) : 0;
  const cooldown = smoother ? cooldownRemainingMs(smoother, smoothing, now) : 0;
  const required = smoother?.candidate
    ? requiredFor(smoother.candidate, smoothing)
    : smoothing.requiredConsecutivePredictions;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Inference</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {model && !model.loaded ? (
          <Banner tone="warning" message={model.unavailableReason ?? 'No model is loaded.'} />
        ) : null}

        <Button
          label={monitoring ? 'Stop monitoring' : 'Start monitoring'}
          variant={monitoring ? 'secondary' : 'primary'}
          onPress={() => (monitoring ? void stop() : void start())}
          loading={starting}
        />

        <Card title="Sensors">
          <Row label="Accelerometer" value={sensors.accelerometer ? 'ACTIVE' : 'UNAVAILABLE'}
            tone={sensors.accelerometer ? c.safe : c.critical} />
          <Row label="Gyroscope" value={sensors.gyroscope ? 'ACTIVE' : 'UNAVAILABLE'}
            tone={sensors.gyroscope ? c.safe : c.caution} />
          <Row label="Motion detection" value={capability?.motionAvailable ? 'ON' : 'OFF'}
            tone={capability?.motionAvailable ? c.safe : c.inkMuted} />
          <Row label="Voice detection" value={capability?.voiceAvailable ? 'ON' : 'OFF'}
            tone={capability?.voiceAvailable ? c.safe : c.inkMuted} />
        </Card>

        <Card title="Current prediction">
          {inference?.prediction ? (
            <>
              <Text style={[styles.prediction, { color: c.ink }]}>
                {inference.prediction.label.replace(/_/g, ' ')}
              </Text>
              <Text style={[styles.confidence, { color: c.accent }]}>
                {(inference.prediction.score * 100).toFixed(1)}% confidence
              </Text>
              <Row label="Inference time" value={`${inference.prediction.inferenceMs} ms`} />
              <Row label="Average" value={`${inference.averageInferenceMs.toFixed(1)} ms`} />
            </>
          ) : (
            <Text style={[styles.hint, { color: c.inkMuted }]}>
              {monitoring ? 'Waiting for a full sensor window…' : 'Start monitoring to see predictions.'}
            </Text>
          )}
        </Card>

        <Card title="Smoothing">
          <Text style={[styles.hint, { color: c.inkMuted }]}>
            A single prediction never reaches the threat engine.{' '}
            {smoothing.requiredConsecutivePredictions} consecutive predictions above{' '}
            {(smoothing.minimumConfidence * 100).toFixed(0)}% are required
            {smoothing.requiredByLabel?.FALL ? ` (${smoothing.requiredByLabel.FALL} for a fall)` : ''}.
          </Text>
          <View style={[styles.track, { backgroundColor: c.surfaceAlt }]}>
            <View
              style={[
                styles.fill,
                { backgroundColor: progress >= 1 ? c.critical : c.accent, width: `${progress * 100}%` },
              ]}
            />
          </View>
          <Row
            label="Run"
            value={`${smoother?.streak.length ?? 0} / ${required}`}
          />
          <Row label="Candidate" value={smoother?.candidate?.replace(/_/g, ' ') ?? '—'} />
          <Row label="Last outcome" value={inference?.reason ?? '—'} />
          <Row label="Accepted" value={inference?.acceptedLabel?.replace(/_/g, ' ') ?? 'none'}
            tone={inference?.acceptedLabel ? c.critical : c.inkMuted} />
          {cooldown > 0 ? (
            <Row label="Cooldown" value={`${Math.ceil(cooldown / 1000)}s`} tone={c.caution} />
          ) : null}
        </Card>

        <Card title="Threat fusion">
          <Row label="Level" value={assessment?.level ?? '—'}
            tone={assessment && assessment.level !== 'NORMAL' ? c.caution : c.safe} />
          <Row label="Score" value={assessment ? assessment.score.toFixed(3) : '—'} />
          <Row label="Motion contribution" value={assessment?.contributions.motion.toFixed(3) ?? '—'} />
          <Row label="Voice contribution" value={assessment?.contributions.voice.toFixed(3) ?? '—'} />
          <Row label="Active modalities" value={String(assessment?.activeModalities ?? 0)} />
          {assessment && assessment.reasons.length > 0 ? (
            <Text style={[styles.hint, { color: c.inkMuted }]}>{assessment.reasons.join(' · ')}</Text>
          ) : null}
        </Card>

        <Card title="Model">
          <Row label="Version" value={model?.version ?? '—'} />
          <Row label="Input" value={model?.inputType ?? '—'} />
          <Row label="Classes" value={String(model?.labels.length ?? 0)} />
          <Row
            label="Trained"
            value={model?.trainedAt ? new Date(model.trainedAt).toLocaleDateString() : '—'}
          />
          <Row label="From sessions" value={String(model?.trainingSessions ?? 0)} />
        </Card>
      </View>
    </Screen>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: tone ?? c.ink }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: spacing.xl,
  },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  close: { fontSize: typography.body.fontSize, fontWeight: '600' },
  body: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between' },
  rowLabel: { fontSize: typography.caption.fontSize },
  rowValue: {
    flexShrink: 1,
    fontSize: typography.caption.fontSize,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    textAlign: 'right',
  },
  prediction: { fontSize: 26, fontWeight: '700' },
  confidence: { fontSize: typography.heading.fontSize, fontWeight: '600' },
  hint: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  track: { borderRadius: radius.pill, height: 8, overflow: 'hidden' },
  fill: { height: '100%' },
});
