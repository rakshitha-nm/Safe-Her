import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { spacing, typography } from '@/theme/tokens';

export function EmptyState({
  icon,
  title,
  message,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
}) {
  const c = useTheme();
  return (
    <View style={styles.wrap}>
      <Ionicons name={icon} size={36} color={c.lineStrong} />
      <Text style={[styles.title, { color: c.ink }]}>{title}</Text>
      <Text style={[styles.message, { color: c.inkMuted }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxxl,
  },
  title: { fontSize: typography.heading.fontSize, fontWeight: '600' },
  message: { fontSize: typography.caption.fontSize, lineHeight: 19, textAlign: 'center' },
});
