import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { radius, spacing, typography } from '@/theme/tokens';

export type BannerTone = 'info' | 'success' | 'warning' | 'error';

/** Inline message block for form-level errors and confirmations. */
export function Banner({ tone, message }: { tone: BannerTone; message: string }) {
  const c = useTheme();
  const tones: Record<BannerTone, { bg: string; fg: string }> = {
    info: { bg: c.accentSoft, fg: c.accent },
    success: { bg: c.safeSoft, fg: c.safe },
    warning: { bg: c.cautionSoft, fg: c.caution },
    error: { bg: c.criticalSoft, fg: c.critical },
  };
  const t = tones[tone];

  return (
    <View
      style={[styles.wrap, { backgroundColor: t.bg, borderLeftColor: t.fg }]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      <Text style={[styles.text, { color: t.fg }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderLeftWidth: 3,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  text: { fontSize: typography.body.fontSize, lineHeight: typography.body.lineHeight },
});
