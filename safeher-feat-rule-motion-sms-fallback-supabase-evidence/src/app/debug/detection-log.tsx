import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { useTheme } from '@/hooks/useTheme';
import { escalationRate, escalationsPerHour } from '@/features/threat/sessionStats';
import { useSafetyStore } from '@/store/safetyStore';
import { radius, spacing, typography } from '@/theme/tokens';

const TICK_MS = 1000;

/**
 * False-alarm analysis.
 *
 * Start monitoring, go about ordinary activity for a measured period, then read
 * the escalation rate here. This is how the thresholds in
 * `features/threat/config.ts` get tuned against evidence rather than taste, and
 * how the figure quoted in the report is produced.
 */
export default function DetectionLogScreen() {
  const c = useTheme();
  const monitoring = useSafetyStore((s) => s.monitoring);
  const stats = useSafetyStore((s) => s.stats);
  const clearStats = useSafetyStore((s) => s.clearStats);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const elapsedMs = stats.startedAt ? now - stats.startedAt : 0;
  const perHour = escalationsPerHour(stats, now);
  const rate = escalationRate(stats);

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Detection log</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {!monitoring && stats.evaluated === 0 ? (
          <Banner
            tone="info"
            message="Turn on automatic detection from the Home tab, then carry on normally. Every assessment is counted here."
          />
        ) : null}

        <Card title="Session">
          <Stat label="Monitoring" value={monitoring ? 'running' : 'stopped'} />
          <Stat label="Elapsed" value={formatDuration(elapsedMs)} />
          <Stat label="Assessments evaluated" value={String(stats.evaluated)} />
          <Stat
            label="Escalations per hour"
            value={perHour === null ? '—' : perHour.toFixed(1)}
            tone={perHour !== null && perHour > 6 ? c.critical : c.ink}
          />
          <Stat
            label="Escalation rate"
            value={rate === null ? '—' : `${(rate * 100).toFixed(2)}%`}
            tone={rate !== null && rate > 0.05 ? c.critical : c.ink}
          />
        </Card>

        <Card title="By level">
          <Stat label="NORMAL" value={String(stats.levelCounts.NORMAL)} tone={c.safe} />
          <Stat label="SUSPICIOUS" value={String(stats.levelCounts.SUSPICIOUS)} tone={c.caution} />
          <Stat label="HIGH_RISK" value={String(stats.levelCounts.HIGH_RISK)} tone={c.critical} />
          <Stat label="EMERGENCY" value={String(stats.levelCounts.EMERGENCY)} tone={c.critical} />
        </Card>

        <Card title="How to read this">
          <Text style={[styles.hint, { color: c.inkMuted }]}>
            Assessments run about twice a second, so a 30-minute walk produces
            roughly 3,600 of them. Every escalation during ordinary activity is a
            false alarm — there is no real emergency to detect on a walk.
            {'\n\n'}
            An escalation rate above a few percent makes the app unusable in
            practice, however good its accuracy looks. Record the rate, the
            activity and the duration in docs/testing.md.
          </Text>
        </Card>

        <Button
          label="Reset counters"
          variant="secondary"
          onPress={clearStats}
          disabled={stats.evaluated === 0}
        />

        <Card title={`Escalations (${stats.escalations.length})`}>
          {stats.escalations.length === 0 ? (
            <EmptyState
              icon="checkmark-circle-outline"
              title="No escalations"
              message="Nothing has risen above NORMAL in this session."
            />
          ) : (
            stats.escalations.map((entry, index) => (
              <View key={`${entry.at}-${index}`} style={[styles.entry, { borderColor: c.line }]}>
                <View style={styles.entryTop}>
                  <Text style={[styles.entryLevel, { color: c.caution }]}>{entry.level}</Text>
                  <Text style={[styles.entryMeta, { color: c.inkMuted }]}>
                    {new Date(entry.at).toLocaleTimeString()} · {entry.score.toFixed(2)}
                  </Text>
                </View>
                {entry.reasons.length > 0 ? (
                  <Text style={[styles.entryMeta, { color: c.inkMuted }]}>
                    {entry.reasons.join(' · ')}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </Card>
      </View>
    </Screen>
  );
}

function formatDuration(ms: number): string {
  if (ms <= 0) return '—';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const c = useTheme();
  return (
    <View style={styles.statRow}>
      <Text style={[styles.statLabel, { color: c.inkMuted }]}>{label}</Text>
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
  statRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  statLabel: { fontSize: typography.caption.fontSize },
  statValue: { fontSize: typography.body.fontSize, fontVariant: ['tabular-nums'], fontWeight: '600' },
  hint: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  entry: { borderRadius: radius.sm, borderWidth: 1, gap: 2, padding: spacing.sm },
  entryTop: { flexDirection: 'row', justifyContent: 'space-between' },
  entryLevel: { fontSize: typography.caption.fontSize, fontWeight: '700' },
  entryMeta: { fontSize: typography.caption.fontSize },
});
