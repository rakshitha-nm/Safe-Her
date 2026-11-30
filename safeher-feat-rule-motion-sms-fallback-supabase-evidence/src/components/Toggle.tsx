import { StyleSheet, Switch, Text, View } from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { spacing, typography } from '@/theme/tokens';

interface ToggleProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

export function Toggle({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
}: ToggleProps) {
  const c = useTheme();
  return (
    <View style={[styles.row, { opacity: disabled ? 0.5 : 1 }]}>
      <View style={styles.text}>
        <Text style={[styles.label, { color: c.ink }]}>{label}</Text>
        {description ? (
          <Text style={[styles.description, { color: c.inkMuted }]}>{description}</Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityHint={description}
        trackColor={{ false: c.lineStrong, true: c.accent }}
        thumbColor={c.surface}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.lg },
  text: { flex: 1, gap: 2 },
  label: { fontSize: typography.body.fontSize, fontWeight: '600' },
  description: { fontSize: typography.caption.fontSize, lineHeight: 18 },
});
