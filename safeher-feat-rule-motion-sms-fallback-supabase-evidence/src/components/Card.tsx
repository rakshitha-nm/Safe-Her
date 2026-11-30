import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { radius, spacing, typography } from '@/theme/tokens';

/** Grouping container. Used sparingly — not every block is a card. */
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: c.surface, borderColor: c.line }]}>
      {title ? (
        <Text style={[styles.title, { color: c.inkMuted }]}>{title.toUpperCase()}</Text>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing.md,
    padding: spacing.lg,
  },
  title: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
});
