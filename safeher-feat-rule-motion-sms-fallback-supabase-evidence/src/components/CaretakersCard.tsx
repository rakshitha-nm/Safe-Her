import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { removeLink, type Guardian } from '@/features/caretakers/caretakerService';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useGuardiansStore } from '@/store/guardiansStore';
import { spacing, typography } from '@/theme/tokens';

/**
 * Her caretakers, on the Contacts tab.
 *
 * A caretaker is different from an SMS contact: they have their own SafeHer
 * account and a dashboard showing her emergencies, live position, recordings and
 * why each alert was raised. That is a lot to hand over, so linking needs a code
 * she creates, and removing someone is one tap.
 */
export function CaretakersCard() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const guardians = useGuardiansStore((s) => s.guardians);
  const error = useGuardiansStore((s) => s.error);

  function confirmRemove(guardian: Guardian) {
    if (!uid) return;
    Alert.alert(
      `Remove ${guardian.guardianName}?`,
      'They will immediately lose access to your emergencies, location and recordings.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void removeLink(uid, guardian.guardianUid).catch(() =>
              Alert.alert('Could not remove', 'Check your connection and try again.')
            ),
        },
      ]
    );
  }

  return (
    <Card title="Caretakers (family dashboard)">
      <Text style={[styles.hint, { color: c.inkMuted }]}>
        Caretakers sign in to SafeHer on their own phone. During an emergency they
        get a push alert and can see your location, recordings and what triggered it.
      </Text>

      {error ? <Text style={[styles.hint, { color: c.critical }]}>{error}</Text> : null}

      {guardians.map((guardian) => (
        <View key={guardian.guardianUid} style={[styles.row, { borderColor: c.line }]}>
          <Ionicons name="person-circle-outline" size={28} color={c.accent} />
          <View style={styles.rowText}>
            <Text style={[styles.name, { color: c.ink }]}>{guardian.guardianName}</Text>
            <Text style={[styles.meta, { color: c.inkMuted }]}>
              {guardian.pushToken ? 'Receives push alerts' : 'Push alerts not set up on their phone yet'}
            </Text>
          </View>
          <Text
            onPress={() => confirmRemove(guardian)}
            style={[styles.remove, { color: c.critical }]}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${guardian.guardianName}`}
          >
            Remove
          </Text>
        </View>
      ))}

      <Button
        label={guardians.length === 0 ? 'Invite a caretaker' : 'Invite another caretaker'}
        variant="secondary"
        onPress={() => router.push('/family/invite')}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  row: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: typography.body.fontSize, fontWeight: '600' },
  meta: { fontSize: 12 },
  remove: { fontSize: typography.caption.fontSize, fontWeight: '600', padding: spacing.sm },
});
