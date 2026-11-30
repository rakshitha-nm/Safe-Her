import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { EmptyState } from '@/components/EmptyState';
import { EventCard } from '@/components/EventCard';
import { Screen } from '@/components/Screen';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import { spacing, typography } from '@/theme/tokens';

export default function HistoryScreen() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const history = useEmergencyStore((s) => s.history);
  const loading = useEmergencyStore((s) => s.historyLoading);
  const error = useEmergencyStore((s) => s.error);
  const loadHistory = useEmergencyStore((s) => s.loadHistory);

  // Reloading on focus also drains the outbox, so opening this tab after
  // reconnecting is enough to push any queued events.
  useFocusEffect(
    useCallback(() => {
      if (uid) void loadHistory(uid);
    }, [uid, loadHistory])
  );

  const unsynced = history.filter((e) => !e.synced).length;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Emergency history</Text>
        <Text style={[styles.subtitle, { color: c.inkMuted }]}>
          {history.length === 0
            ? 'Every emergency you trigger is recorded here.'
            : `${history.length} event${history.length === 1 ? '' : 's'} recorded.`}
        </Text>
      </View>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}
        {unsynced > 0 ? (
          <Banner
            tone="warning"
            message={`${unsynced} event${unsynced === 1 ? '' : 's'} not yet uploaded. They will sync automatically when you are online.`}
          />
        ) : null}

        {loading && history.length === 0 ? (
          <ActivityIndicator style={styles.loader} color={c.accent} />
        ) : history.length === 0 ? (
          <EmptyState
            icon="time-outline"
            title="No emergencies recorded"
            message="Nothing has been triggered yet. That is the outcome you want."
          />
        ) : (
          <View style={styles.list}>
            {history.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onPress={() => router.push(`/event/${event.id}`)}
              />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, paddingBottom: spacing.xl },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  subtitle: { fontSize: typography.caption.fontSize },
  body: { gap: spacing.lg },
  list: { gap: spacing.sm },
  loader: { paddingVertical: spacing.xxxl },
});
