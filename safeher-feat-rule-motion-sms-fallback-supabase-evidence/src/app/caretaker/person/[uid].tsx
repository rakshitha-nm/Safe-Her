import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { EventCard } from '@/components/EventCard';
import { Screen } from '@/components/Screen';
import { removeLink } from '@/features/caretakers/caretakerService';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { feedFor, useCaretakerStore } from '@/store/caretakerStore';
import { spacing, typography } from '@/theme/tokens';

/** One person's emergencies, newest first, read-only. */
export default function PersonScreen() {
  const c = useTheme();
  const { uid: ownerUid } = useLocalSearchParams<{ uid: string }>();
  const me = useAuthStore((s) => s.user?.uid ?? null);
  const person = useCaretakerStore((s) => s.linked.find((l) => l.ownerUid === ownerUid));
  const feed = useCaretakerStore((s) => feedFor(s.feeds, ownerUid));
  const [busy, setBusy] = useState(false);

  function confirmUnlink() {
    if (!me) return;
    Alert.alert(
      `Stop being ${person?.ownerName ?? 'her'} caretaker?`,
      'You will no longer see her emergencies or receive alerts. She would need to invite you again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unlink',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await removeLink(ownerUid, me);
              router.back();
            } catch {
              setBusy(false);
              Alert.alert('Could not unlink', 'Check your connection and try again.');
            }
          },
        },
      ]
    );
  }

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]} numberOfLines={1}>
          {person?.ownerName ?? 'Emergencies'}
        </Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {feed.error ? <Banner tone={feed.accessRemoved ? 'warning' : 'error'} message={feed.error} /> : null}

        {feed.loading ? (
          <ActivityIndicator color={c.accent} />
        ) : feed.events.length === 0 && !feed.error ? (
          <EmptyState
            icon="shield-checkmark-outline"
            title="No emergencies"
            message="When her phone raises an emergency it appears here, and you get an alert."
          />
        ) : (
          <View style={styles.list}>
            {feed.events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onPress={() =>
                  router.push({
                    pathname: '/caretaker/event/[ownerUid]/[eventId]',
                    params: { ownerUid, eventId: event.id },
                  })
                }
              />
            ))}
          </View>
        )}

        <Button
          label={feed.accessRemoved ? 'Remove from my list' : 'Unlink'}
          variant="ghost"
          loading={busy}
          onPress={confirmUnlink}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    paddingBottom: spacing.xl,
  },
  title: { flex: 1, fontSize: typography.title.fontSize, fontWeight: '700' },
  close: { fontSize: typography.body.fontSize, fontWeight: '600' },
  body: { gap: spacing.lg },
  list: { gap: spacing.sm },
});
