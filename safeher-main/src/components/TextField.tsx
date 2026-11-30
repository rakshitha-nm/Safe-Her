import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type TextInputProps,
} from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

interface TextFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string | null;
  placeholder?: string;
  secure?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoComplete?: TextInputProps['autoComplete'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  editable?: boolean;
  onSubmitEditing?: () => void;
  maxLength?: number;
  /**
   * Fixed text shown inside the field, before the input. For a part of the
   * value the user cannot change — a country code — so that what is stored is
   * visible without being editable or having to be typed.
   */
  prefix?: string;
}

export function TextField({
  label,
  value,
  onChangeText,
  error,
  placeholder,
  secure = false,
  keyboardType,
  autoComplete,
  autoCapitalize = 'none',
  editable = true,
  onSubmitEditing,
  maxLength,
  prefix,
}: TextFieldProps) {
  const c = useTheme();
  const [revealed, setRevealed] = useState(false);
  const [focused, setFocused] = useState(false);

  const borderColor = error ? c.critical : focused ? c.accent : c.line;

  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: c.inkMuted }]}>{label.toUpperCase()}</Text>
      <View style={[styles.inputRow, { backgroundColor: c.surface, borderColor }]}>
        {prefix ? (
          <Text
            style={[styles.prefix, { color: c.inkMuted }]}
            // Folded into the input's own label instead, so a screen reader
            // announces the number once rather than as two stray fragments.
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            {prefix}
          </Text>
        ) : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={c.inkMuted}
          secureTextEntry={secure && !revealed}
          keyboardType={keyboardType}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          editable={editable}
          onSubmitEditing={onSubmitEditing}
          maxLength={maxLength}
          accessibilityLabel={prefix ? `${label}, ${prefix}` : label}
          style={[styles.input, { color: c.ink }]}
        />
        {secure ? (
          <Pressable
            onPress={() => setRevealed((r) => !r)}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            hitSlop={8}
            style={styles.reveal}
          >
            <Text style={[styles.revealText, { color: c.accent }]}>
              {revealed ? 'Hide' : 'Show'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text style={[styles.error, { color: c.critical }]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  label: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
  inputRow: {
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
  },
  input: { flex: 1, fontSize: typography.body.fontSize, paddingVertical: spacing.md },
  prefix: { fontSize: typography.body.fontSize, paddingRight: spacing.xs },
  reveal: { paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  revealText: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  error: { fontSize: typography.caption.fontSize },
});
