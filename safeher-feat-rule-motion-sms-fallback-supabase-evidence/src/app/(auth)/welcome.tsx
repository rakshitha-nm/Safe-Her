import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { useTheme } from '@/hooks/useTheme';
import type { UserRole } from '@/types/user';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

const CHOICES: {
  role: UserRole;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}[] = [
  {
    role: 'user',
    icon: 'shield-checkmark-outline',
    title: "I'm the user",
    body: 'Protect yourself: detect emergencies, alert your contacts and record what happens.',
  },
  {
    role: 'caretaker',
    icon: 'people-outline',
    title: "I'm a caretaker",
    body: 'Family dashboard: see her emergencies, location, recordings and why the alert was raised.',
  },
];

export default function WelcomeScreen() {
  const c = useTheme();

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.wordmark, { color: c.ink }]}>SafeHer</Text>
        <Text style={[styles.tagline, { color: c.inkMuted }]}>How will you use SafeHer?</Text>
      </View>

      <View style={styles.choices}>
        {CHOICES.map((choice) => (
          <Pressable
            key={choice.role}
            onPress={() => router.push({ pathname: '/login', params: { role: choice.role } })}
            accessibilityRole="button"
            accessibilityLabel={choice.title}
            style={({ pressed }) => [
              styles.choice,
              { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <View style={[styles.icon, { backgroundColor: c.accentSoft }]}>
              <Ionicons name={choice.icon} size={26} color={c.accent} />
            </View>
            <View style={styles.choiceText}>
              <Text style={[styles.choiceTitle, { color: c.ink }]}>{choice.title}</Text>
              <Text style={[styles.choiceBody, { color: c.inkMuted }]}>{choice.body}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.inkMuted} />
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, paddingBottom: spacing.xxl, paddingTop: spacing.xxl },
  wordmark: { fontSize: typography.display.fontSize, fontWeight: '700', letterSpacing: -0.5 },
  tagline: { fontSize: typography.body.fontSize },
  choices: { gap: spacing.lg },
  choice: {
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET,
    padding: spacing.lg,
  },
  icon: {
    alignItems: 'center',
    borderRadius: radius.pill,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  choiceText: { flex: 1, gap: spacing.xs },
  choiceTitle: { fontSize: typography.heading.fontSize, fontWeight: '600' },
  choiceBody: { fontSize: typography.caption.fontSize, lineHeight: 18 },
});
