import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { lastKnownPosition, summariseForCaretaker } from '@/features/caretakers/caretakerStatus';
import type { LinkedUser } from '@/features/caretakers/caretakerService';
import { describeStatus, describeTrigger, pointMapsUrl } from '@/features/emergency/eventSummary';
import { useTheme } from '@/hooks/useTheme';
import { feedFor, useCaretakerStore } from '@/store/caretakerStore';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

function ago(ms: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(ms).toLocaleDateString();
}

export default function CaretakerDashboard() {
  const c = useTheme();
  const linked = useCaretakerStore((s) => s.linked);
  const loading = useCaretakerStore((s) => s.linkedLoading);
  const error = useCaretakerStore((s) => s.linkedError);
  const pushEnabled = useCaretakerStore((s) => s.pushEnabled);

  return (
    <Screen scroll>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: c.ink }]}>Family dashboard</Text>
          <Text style={[styles.subtitle, { color: c.inkMuted }]}>
            {linked.length === 0
              ? 'You are not linked to anyone yet.'
              : `Looking after ${linked.length} ${linked.length === 1 ? 'person' : 'people'}.`}
          </Text>
        </View>
        <Pressable
          onPress={() => router.push('/caretaker/link')}
          accessibilityRole="button"
          accessibilityLabel="Link to someone"
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Ionicons name="add" size={24} color={c.accentInk} />
        </Pressable>
      </View>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}
        {pushEnabled === false && linked.length > 0 ? (
          <Banner
            tone="warning"
            message="Notifications are off, so you will not be alerted when an emergency starts. Turn on notifications for SafeHer in your phone settings."
          />
        ) : null}

        {loading ? (
          <ActivityIndicator style={styles.loader} color={c.accent} />
        ) : linked.length === 0 ? (
          <>
            <EmptyState
              icon="people-outline"
              title="Link to her account"
              message="In her SafeHer app she opens Contacts → Invite a caretaker and reads you the code. Enter it here."
            />
            <Button label="Enter invite code" onPress={() => router.push('/caretaker/link')} />
          </>
        ) : (
          linked.map((person) => <PersonCard key={person.ownerUid} person={person} />)
        )}
      </View>
    </Screen>
  );
}

function PersonCard({ person }: { person: LinkedUser }) {
  const c = useTheme();
  const feed = useCaretakerStore((s) => feedFor(s.feeds, person.ownerUid));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  const summary = summariseForCaretaker(feed.events, now);
  const active = summary.active;
  const position = active ? lastKnownPosition(active) : null;
  const accent = feed.accessRemoved ? c.inkMuted : active ? c.critical : c.safe;

  const openPerson = () =>
    router.push({ pathname: '/caretaker/person/[uid]', params: { uid: person.ownerUid } });

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: active ? c.criticalSoft : c.surface,
          borderColor: accent,
        },
      ]}
    >
      <Pressable onPress={openPerson} accessibilityRole="button" style={styles.cardHead}>
        <View style={[styles.dot, { backgroundColor: accent }]} />
        <View style={styles.cardHeadText}>
          <Text style={[styles.name, { color: c.ink }]}>{person.ownerName}</Text>
          <Text style={[styles.status, { color: accent }]}>
            {feed.loading
              ? 'LOADING…'
              : feed.accessRemoved
                ? 'ACCESS REMOVED'
                : active
                  ? 'EMERGENCY ACTIVE'
                  : 'NO ACTIVE EMERGENCY'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
      </Pressable>

      {feed.error && !feed.loading ? (
        <Text style={[styles.meta, { color: c.inkMuted }]}>{feed.error}</Text>
      ) : null}

      {active ? (
        <View style={styles.activeBody}>
          <Text style={[styles.trigger, { color: c.ink }]}>{describeTrigger(active)}</Text>
          {active.triggerReasons.length > 0 ? (
            <Text style={[styles.meta, { color: c.ink }]}>{active.triggerReasons.join(' · ')}</Text>
          ) : null}
          <Text style={[styles.meta, { color: c.inkMuted }]}>
            Started {ago(active.createdAt, now)} · {describeStatus(active.status)}
          </Text>
          <Text style={[styles.meta, { color: c.inkMuted }]}>
            {position
              ? `Last position ${ago(position.capturedAt, now)}${
                  position.accuracy !== null ? ` · ±${Math.round(position.accuracy)} m` : ''
                }`
              : active.locationFailure
                ? 'Her phone could not get a location.'
                : 'Waiting for her location…'}
          </Text>
          {position ? (
            <Button
              label="Open her location in Maps"
              variant="danger"
              onPress={() => void Linking.openURL(pointMapsUrl(position))}
            />
          ) : null}
          <Button
            label="Details, recording & why it triggered"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/caretaker/event/[ownerUid]/[eventId]',
                params: { ownerUid: person.ownerUid, eventId: active.id },
              })
            }
          />
        </View>
      ) : summary.latest && !feed.accessRemoved ? (
        <Text style={[styles.meta, { color: c.inkMuted }]}>
          Last event: {describeTrigger(summary.latest)} · {describeStatus(summary.latest.status)} ·{' '}
          {ago(summary.latest.createdAt, now)}
        </Text>
      ) : !feed.loading && !feed.accessRemoved ? (
        <Text style={[styles.meta, { color: c.inkMuted }]}>No emergencies recorded.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  headerText: { flex: 1, gap: spacing.xs },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  subtitle: { fontSize: typography.caption.fontSize },
  addButton: {
    alignItems: 'center',
    borderRadius: radius.md,
    height: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    width: MIN_TOUCH_TARGET,
  },
  body: { gap: spacing.lg },
  loader: { paddingVertical: spacing.xxxl },
  card: { borderLeftWidth: 4, borderRadius: radius.md, gap: spacing.sm, padding: spacing.lg },
  cardHead: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  cardHeadText: { flex: 1, gap: 2 },
  dot: { borderRadius: radius.pill, height: 12, width: 12 },
  name: { fontSize: typography.heading.fontSize, fontWeight: '600' },
  status: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  activeBody: { gap: spacing.sm },
  trigger: { fontSize: typography.body.fontSize, fontWeight: '700' },
  meta: { fontSize: typography.caption.fontSize, lineHeight: 18 },
});
