import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EventDetailView } from '@/components/EventDetailView';
import { Screen } from '@/components/Screen';
import { useContactsStore } from '@/store/contactsStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import type { EmergencyEvent } from '@/types/emergency';
import { spacing } from '@/theme/tokens';

/** One of the user's own emergencies. The layout lives in EventDetailView. */
export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  const contacts = useContactsStore((s) => s.contacts);

  // Read straight from the store rather than the database. History is loaded at
  // launch and refreshed whenever the History tab is opened, and the emergency
  // in progress lives in `activeEvent` — so an id that is in neither is genuinely
  // not on this device. Fetching it asynchronously would only add a loading
  // state and a redundant read.
  const event = useEmergencyStore(
    (s): EmergencyEvent | null =>
      s.history.find((e) => e.id === id) ??
      (s.activeEvent?.id === id ? s.activeEvent : null)
  );

  const [now, setNow] = useState(() => Date.now());
  const backUpEvidence = useEmergencyStore((s) => s.backUpEvidence);

  // Retries any clip that never reached Supabase — recorded offline, or before
  // cloud backup existed. Only once recording has finished for this event.
  const hasLocalClips = event?.evidencePaths.some((p) => p.startsWith('file:')) ?? false;
  useEffect(() => {
    if (event?.resolvedAt && hasLocalClips) void backUpEvidence(event.id);
  }, [event?.id, event?.resolvedAt, hasLocalClips, backUpEvidence]);

  // Only ticks for an emergency that is still running.
  useEffect(() => {
    if (event?.resolvedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [event?.resolvedAt]);

  if (!event) {
    return (
      <Screen>
        <View style={styles.gap}>
          <Banner tone="warning" message="That emergency is no longer stored on this device." />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  const notified = event.notifiedContactIds.map(
    (contactId) => contacts.find((contact) => contact.id === contactId)?.name ?? 'Removed contact'
  );

  return (
    <Screen scroll>
      <EventDetailView
        event={event}
        now={now}
        audience="self"
        title="Emergency detail"
        onClose={() => router.back()}
        notifiedNames={notified}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing.lg },
});
