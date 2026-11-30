import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatCoordinates } from '@/features/location/locationService';
import { useTheme } from '@/hooks/useTheme';
import type { EmergencyEvent } from '@/types/emergency';
import { radius, spacing, typography } from '@/theme/tokens';

export function EventCard({
  event,
  onPress,
}: {
  event: EmergencyEvent;
  onPress?: () => void;
}) {
  const c = useTheme();
  const resolved = event.status === 'RESOLVED' || event.status === 'CANCELLED';
  const accent = resolved ? c.safe : c.critical;

  const content = (
    <>
      <View style={[styles.stripe, { backgroundColor: accent }]} />
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: c.ink }]}>
            {event.triggerType === 'MANUAL_SOS' ? 'Manual SOS' : 'Automatic detection'}
          </Text>
          <Text style={[styles.status, { color: accent }]}>{event.status}</Text>
        </View>

        <Text style={[styles.meta, { color: c.inkMuted }]}>
          {new Date(event.createdAt).toLocaleString()}
        </Text>

        <View style={styles.row}>
          <Ionicons
            name={event.location ? 'location-outline' : 'alert-circle-outline'}
            size={14}
            color={c.inkMuted}
          />
          <Text style={[styles.meta, { color: c.inkMuted }]} numberOfLines={1}>
            {event.location
              ? formatCoordinates(event.location)
              : `Location unavailable${event.locationFailure ? ` (${event.locationFailure.toLowerCase().replace(/_/g, ' ')})` : ''}`}
          </Text>
        </View>

        <View style={styles.row}>
          <Ionicons name="people-outline" size={14} color={c.inkMuted} />
          <Text style={[styles.meta, { color: c.inkMuted }]}>
            {event.notifiedContactIds.length > 0
              ? `${event.notifiedContactIds.length} contact${event.notifiedContactIds.length === 1 ? '' : 's'} alerted`
              : 'No contacts alerted'}
          </Text>
        </View>

        {event.triggerReasons.length > 0 ? (
          <Text style={[styles.reasons, { color: c.inkMuted }]}>
            {event.triggerReasons.join(' · ')}
          </Text>
        ) : null}

        {!event.synced ? (
          <View style={[styles.pending, { backgroundColor: c.cautionSoft }]}>
            <Text style={[styles.pendingText, { color: c.caution }]}>
              QUEUED — NOT YET SYNCED
            </Text>
          </View>
        ) : null}
      </View>

      {onPress ? (
        <View style={styles.chevron}>
          <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
        </View>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.wrap, { backgroundColor: c.surface, borderColor: c.line }]}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${event.triggerType === 'MANUAL_SOS' ? 'Manual SOS' : 'Automatic detection'} on ${new Date(event.createdAt).toLocaleString()}`}
      accessibilityHint="Opens the full record for this emergency"
      style={({ pressed }) => [
        styles.wrap,
        { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  stripe: { width: 3 },
  // Centred against the card rather than the text block, so it reads as an
  // affordance for the whole row.
  chevron: { alignSelf: 'center', paddingRight: spacing.md },
  body: { flex: 1, gap: spacing.xs, padding: spacing.lg },
  titleRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  title: { fontSize: typography.body.fontSize, fontWeight: '600' },
  status: { fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  meta: { flexShrink: 1, fontSize: typography.caption.fontSize },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs },
  reasons: { fontSize: typography.caption.fontSize, fontStyle: 'italic' },
  pending: {
    alignSelf: 'flex-start',
    borderRadius: radius.sm,
    marginTop: spacing.xs,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pendingText: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
});
