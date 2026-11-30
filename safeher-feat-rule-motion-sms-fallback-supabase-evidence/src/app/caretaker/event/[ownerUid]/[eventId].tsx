import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EventDetailView } from '@/components/EventDetailView';
import { Screen } from '@/components/Screen';
import { feedFor, useCaretakerStore } from '@/store/caretakerStore';
import { spacing } from '@/theme/tokens';

/**
 * One of her emergencies, as her caretaker sees it.
 *
 * Read from the live feed, so while the emergency runs the position, status and
 * recordings update on their own as her phone reports them.
 */
export default function CaretakerEventScreen() {
  const { ownerUid, eventId } = useLocalSearchParams<{ ownerUid: string; eventId: string }>();
  const person = useCaretakerStore((s) => s.linked.find((l) => l.ownerUid === ownerUid));
  const feed = useCaretakerStore((s) => feedFor(s.feeds, ownerUid));
  const event = feed.events.find((e) => e.id === eventId) ?? null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (event?.resolvedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [event?.resolvedAt]);

  if (!event) {
    return (
      <Screen>
        <View style={styles.gap}>
          {feed.loading ? (
            <ActivityIndicator />
          ) : (
            <Banner
              tone="warning"
              message={feed.error ?? 'That emergency could not be found. It may be older than the last 20.'}
            />
          )}
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <EventDetailView
        event={event}
        now={now}
        audience="caretaker"
        title={person ? `${person.ownerName}'s emergency` : 'Emergency'}
        onClose={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))}
        notifiedNames={null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.lg },
});
