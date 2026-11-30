import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Manual SOS.
 *
 * One press, no confirmation dialog. A person in danger should not have to
 * clear a modal first, and nothing irreversible happens on press: the emergency
 * is recorded, but no message leaves the device until the user taps again on the
 * next screen. That makes the fast path safe rather than risky.
 */
export function EmergencyButton({
  onPress,
  disabled = false,
}: {
  onPress: () => void;
  disabled?: boolean;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel="Emergency SOS"
      accessibilityHint="Starts an emergency immediately. You can cancel on the next screen."
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: c.critical,
          opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
        },
      ]}
    >
      <View style={styles.inner}>
        <Text style={[styles.label, { color: c.onCritical }]}>SOS</Text>
        <Text style={[styles.hint, { color: c.onCritical }]}>
          Press to start an emergency
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: radius.lg,
    justifyContent: 'center',
    minHeight: 132,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
  },
  inner: { alignItems: 'center', gap: spacing.xs },
  label: { fontSize: 44, fontWeight: '800', letterSpacing: 2 },
  hint: { fontSize: typography.caption.fontSize, opacity: 0.9 },
});
