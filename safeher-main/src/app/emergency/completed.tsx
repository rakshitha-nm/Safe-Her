import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { EventCard } from '@/components/EventCard';
import { EvidencePlayer } from '@/components/EvidencePlayer';
import { Screen } from '@/components/Screen';
import { useTheme } from '@/hooks/useTheme';
import { useEmergencyStore } from '@/store/emergencyStore';
import { useSafetyStore } from '@/store/safetyStore';
import { spacing, typography } from '@/theme/tokens';

export default function EmergencyCompletedScreen() {
  const c = useTheme();
  const event = useEmergencyStore((s) => s.activeEvent);
  const reset = useEmergencyStore((s) => s.dispatch);

  function done() {
    reset({ type: 'RESET' });
    // RESET lands on IDLE, where THREAT_HIGH is discarded — but the sensors and
    // the keyword listener are still running if the user never turned them off.
    // Without this the toggle read as on while no detection could ever start a
    // countdown again.
    if (useSafetyStore.getState().monitoring) reset({ type: 'START_MONITORING' });
    router.replace('/');
  }

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Ionicons name="checkmark-circle" size={44} color={c.safe} />
        <Text style={[styles.title, { color: c.ink }]}>Emergency ended</Text>
        <Text style={[styles.subtitle, { color: c.inkMuted }]}>
          {event?.resolvedAt
            ? `Marked safe at ${new Date(event.resolvedAt).toLocaleTimeString()}.`
            : 'This emergency has been closed.'}
        </Text>
      </View>

      <View style={styles.body}>
        {event ? <EventCard event={event} /> : null}

        {event?.evidencePaths.map((path, index) => (
          <EvidencePlayer key={path} path={path} index={index + 1} />
        ))}

        {event && !event.synced ? (
          <Text style={[styles.note, { color: c.inkMuted }]}>
            This event is saved on your device and will upload automatically when
            you are back online.
          </Text>
        ) : null}

        <Button label="Done" onPress={done} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.xl, paddingTop: spacing.xl },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  subtitle: { fontSize: typography.body.fontSize, textAlign: 'center' },
  body: { gap: spacing.lg },
  note: { fontSize: typography.caption.fontSize, lineHeight: 19 },
});
