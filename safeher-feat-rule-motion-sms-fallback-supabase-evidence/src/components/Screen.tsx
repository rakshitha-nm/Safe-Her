import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/useTheme';
import { spacing } from '@/theme/tokens';

interface ScreenProps {
  children: ReactNode;
  /** Wraps content in a ScrollView. Use for forms and long content. */
  scroll?: boolean;
  /** Lifts content above the keyboard. Use on any screen with text inputs. */
  keyboardAware?: boolean;
}

export function Screen({ children, scroll = false, keyboardAware = false }: ScreenProps) {
  const c = useTheme();
  const insets = useSafeAreaInsets();

  const padding = {
    paddingTop: insets.top + spacing.lg,
    paddingBottom: insets.bottom + spacing.xl,
    paddingHorizontal: spacing.xl,
  };

  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.scrollContent, padding]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.fill, padding]}>{children}</View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: c.ground }]}>
      {keyboardAware ? (
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrollContent: { flexGrow: 1 },
});
