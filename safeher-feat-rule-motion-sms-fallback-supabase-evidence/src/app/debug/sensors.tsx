import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { sensorMonitor } from '@/features/sensors/sensorService';
import { useTheme } from '@/hooks/useTheme';
import type { SamplingStats, SensorAvailability, SensorSample } from '@/types/sensor';
import { radius, spacing, typography } from '@/theme/tokens';
import { SAMPLE_RATE_HZ } from '@/utils/constants';

const UI_REFRESH_MS = 100;

/**
 * Sensor debug screen, and the instrument for the Phase 4 background spike.
 *
 * Reading sensors at 50 Hz into React state would re-render 50 times a second,
 * so samples land in a ref and the UI is repainted on a fixed 10 Hz timer.
 */
export default function SensorDebugScreen() {
  const c = useTheme();
  const [availability, setAvailability] = useState<SensorAvailability | null>(null);
  const [running, setRunning] = useState(false);
  const [sample, setSample] = useState<SensorSample | null>(null);
  const [stats, setStats] = useState<SamplingStats | null>(null);
  const [backgroundedFor, setBackgroundedFor] = useState(0);

  const latest = useRef<SensorSample | null>(null);
  const leftAt = useRef<number | null>(null);

  useEffect(() => {
    void sensorMonitor.checkAvailability().then(setAvailability);
    return () => sensorMonitor.stop();
  }, []);

  useEffect(() => {
    const unsubscribe = sensorMonitor.subscribe((s) => {
      latest.current = s;
    });
    const timer = setInterval(() => {
      setSample(latest.current);
      setStats(sensorMonitor.getStats());
    }, UI_REFRESH_MS);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);

  // Measures how long the app spent in the background, so the gap statistics
  // can be read against a known off-screen interval.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        leftAt.current = Date.now();
      } else if (state === 'active' && leftAt.current) {
        setBackgroundedFor(Date.now() - leftAt.current);
        leftAt.current = null;
      }
    });
    return () => subscription.remove();
  }, []);

  const toggle = useCallback(async () => {
    if (running) {
      sensorMonitor.stop();
      setRunning(false);
    } else {
      setBackgroundedFor(0);
      setRunning(await sensorMonitor.start());
    }
  }, [running]);

  const magnitude = sample
    ? Math.sqrt(sample.ax ** 2 + sample.ay ** 2 + sample.az ** 2)
    : 0;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Sensor debug</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {availability && !availability.accelerometer ? (
          <Banner tone="error" message="This device has no accelerometer. Motion sensing is unavailable." />
        ) : null}
        {availability && availability.accelerometer && !availability.gyroscope ? (
          <Banner
            tone="warning"
            message="No gyroscope on this device. Rotation channels will be zero and the motion score will be degraded."
          />
        ) : null}

        <Button
          label={running ? 'Stop sampling' : 'Start sampling'}
          variant={running ? 'secondary' : 'primary'}
          onPress={toggle}
          disabled={availability !== null && !availability.accelerometer}
        />

        <Card title="Live reading">
          <View style={styles.axes}>
            <Axis label="ax" value={sample?.ax ?? 0} unit="g" />
            <Axis label="ay" value={sample?.ay ?? 0} unit="g" />
            <Axis label="az" value={sample?.az ?? 0} unit="g" />
          </View>
          <View style={styles.axes}>
            <Axis label="gx" value={sample?.gx ?? 0} unit="r/s" />
            <Axis label="gy" value={sample?.gy ?? 0} unit="r/s" />
            <Axis label="gz" value={sample?.gz ?? 0} unit="r/s" />
          </View>
          <View style={styles.meterRow}>
            <Text style={[styles.meterLabel, { color: c.inkMuted }]}>|a|</Text>
            <View style={[styles.meterTrack, { backgroundColor: c.surfaceAlt }]}>
              <View
                style={[
                  styles.meterFill,
                  {
                    backgroundColor: magnitude > 2 ? c.critical : c.accent,
                    width: `${Math.min(100, (magnitude / 3) * 100)}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.meterValue, { color: c.ink }]}>{magnitude.toFixed(2)}</Text>
          </View>
        </Card>

        <Card title="Delivery statistics">
          <Stat label="Samples" value={stats ? String(stats.samples) : '—'} />
          <Stat
            label="Measured rate"
            value={stats && stats.hz > 0 ? `${stats.hz.toFixed(1)} Hz` : '—'}
            hint={`requested ${SAMPLE_RATE_HZ} Hz`}
          />
          <Stat
            label="Duration"
            value={stats ? `${(stats.durationMs / 1000).toFixed(0)} s` : '—'}
          />
          <Stat
            label="Gaps over 1 s"
            value={stats ? String(stats.gapsOver1s) : '—'}
            tone={stats && stats.gapsOver1s > 0 ? c.critical : c.safe}
          />
          <Stat
            label="Longest gap"
            value={stats ? `${(stats.longestGapMs / 1000).toFixed(1)} s` : '—'}
            tone={stats && stats.longestGapMs > 1000 ? c.critical : c.safe}
          />
          <Stat
            label="Time backgrounded"
            value={backgroundedFor > 0 ? `${(backgroundedFor / 1000).toFixed(0)} s` : '—'}
          />
        </Card>

        <Card title="How to run the background spike">
          <Text style={[styles.instructions, { color: c.inkMuted }]}>
            1. Press Start sampling.{'\n'}
            2. Note the sample count, then switch to another app or lock the
            screen for about 60 seconds.{'\n'}
            3. Return here and compare.{'\n\n'}
            If the sample count barely moved and the longest gap is close to the
            time backgrounded, Android stopped delivering sensor events — the
            expected result, and the reason monitoring is scoped to the
            foreground. Record the numbers in docs/technical-limitations.md.
          </Text>
        </Card>
      </View>
    </Screen>
  );
}

function Axis({ label, value, unit }: { label: string; value: number; unit: string }) {
  const c = useTheme();
  return (
    <View style={[styles.axis, { backgroundColor: c.surfaceAlt }]}>
      <Text style={[styles.axisLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.axisValue, { color: c.ink }]}>{value.toFixed(3)}</Text>
      <Text style={[styles.axisUnit, { color: c.inkMuted }]}>{unit}</Text>
    </View>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  const c = useTheme();
  return (
    <View style={styles.statRow}>
      <View>
        <Text style={[styles.statLabel, { color: c.inkMuted }]}>{label}</Text>
        {hint ? <Text style={[styles.statHint, { color: c.inkMuted }]}>{hint}</Text> : null}
      </View>
      <Text style={[styles.statValue, { color: tone ?? c.ink }]}>{value}</Text>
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
  axes: { flexDirection: 'row', gap: spacing.sm },
  axis: { borderRadius: radius.sm, flex: 1, gap: 1, padding: spacing.sm },
  axisLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  axisValue: { fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '600' },
  axisUnit: { fontSize: 9 },
  meterRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  meterLabel: { fontSize: 11, fontWeight: '700', width: 20 },
  meterTrack: { borderRadius: radius.pill, flex: 1, height: 8, overflow: 'hidden' },
  meterFill: { height: '100%' },
  meterValue: { fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '600', width: 44, textAlign: 'right' },
  statRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  statLabel: { fontSize: typography.caption.fontSize },
  statHint: { fontSize: 10 },
  statValue: { fontSize: typography.body.fontSize, fontVariant: ['tabular-nums'], fontWeight: '600' },
  instructions: { fontSize: typography.caption.fontSize, lineHeight: 20 },
});
