import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import type { EmergencyContact } from '@/types/contact';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

export function ContactCard({
  contact,
  onPress,
}: {
  contact: EmergencyContact;
  onPress: () => void;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${contact.name}, ${contact.relationship || 'contact'}`}
      accessibilityHint="Opens this contact for editing"
      style={({ pressed }) => [
        styles.wrap,
        { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.name, { color: c.ink }]} numberOfLines={1}>
            {contact.name}
          </Text>
          {contact.isEmergencyContact ? (
            <View style={[styles.badge, { backgroundColor: c.safeSoft }]}>
              <Text style={[styles.badgeText, { color: c.safe }]}>ALERTS</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.detail, { color: c.inkMuted }]} numberOfLines={1}>
          {[contact.relationship, contact.phone].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET + 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  body: { flex: 1, gap: 2 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  name: { flexShrink: 1, fontSize: typography.body.fontSize, fontWeight: '600' },
  badge: { borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  detail: { fontSize: typography.caption.fontSize },
});
