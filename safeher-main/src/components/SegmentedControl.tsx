import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

interface SegmentedControlProps<T extends string | number> {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  formatLabel?: (value: T) => string;
  accessibilityLabel: string;
}

export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  formatLabel,
  accessibilityLabel,
}: SegmentedControlProps<T>) {
  const c = useTheme();
  return (
    <View
      style={[styles.wrap, { backgroundColor: c.surfaceAlt, borderColor: c.line }]}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={String(option)}
            onPress={() => onChange(option)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            style={[
              styles.segment,
              selected && { backgroundColor: c.surface, borderColor: c.accent },
            ]}
          >
            <Text
              style={[styles.label, { color: selected ? c.accent : c.inkMuted }]}
              numberOfLines={1}
            >
              {formatLabel ? formatLabel(option) : String(option)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
  },
  segment: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: radius.sm,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
  },
  label: { fontSize: typography.caption.fontSize, fontWeight: '600' },
});
