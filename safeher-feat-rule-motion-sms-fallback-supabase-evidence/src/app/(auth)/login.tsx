import { Link, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { login } from '@/features/auth/authService';
import { describeAuthError } from '@/features/auth/errors';
import { parseRole } from '@/features/auth/roles';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { spacing, typography } from '@/theme/tokens';
import { validateEmail } from '@/utils/validation';

export default function LoginScreen() {
  const c = useTheme();
  const role = parseRole(useLocalSearchParams<{ role?: string }>().role);
  const roleError = useAuthStore((s) => s.roleError);
  const setExpectedRole = useAuthStore((s) => s.setExpectedRole);
  const clearRoleError = useAuthStore((s) => s.clearRoleError);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A refusal belongs to the attempt that caused it, not to the next visit.
  useEffect(() => clearRoleError, [clearRoleError]);

  async function onSubmit() {
    clearRoleError();
    const emailProblem = validateEmail(email);
    setEmailError(emailProblem);
    setFormError(null);
    if (emailProblem) return;
    if (!password) {
      setFormError('Enter your password.');
      return;
    }

    setBusy(true);
    try {
      // On success the auth listener swaps the navigation tree; no manual
      // navigation here, which avoids racing the redirect. The expected role
      // lets the listener refuse an account of the other kind.
      setExpectedRole(role);
      await login(email, password);
    } catch (error) {
      setExpectedRole(null);
      setFormError(describeAuthError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll keyboardAware>
      <View style={styles.header}>
        <Text style={[styles.wordmark, { color: c.ink }]}>SafeHer</Text>
        <Text style={[styles.tagline, { color: c.inkMuted }]}>
          {role === 'caretaker'
            ? 'Caretaker sign in — your family dashboard.'
            : 'Sign in to continue.'}
        </Text>
      </View>

      <View style={styles.form}>
        {formError ? <Banner tone="error" message={formError} /> : null}
        {roleError ? <Banner tone="error" message={roleError} /> : null}

        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={emailError}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoComplete="email"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          placeholder="Your password"
          secure
          autoComplete="current-password"
          onSubmitEditing={onSubmit}
        />

        <Link href="/forgot-password" style={styles.inlineLink}>
          <Text style={[styles.linkText, { color: c.accent }]}>Forgot password?</Text>
        </Link>

        <Button label="Sign in" onPress={onSubmit} loading={busy} />
      </View>

      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: c.inkMuted }]}>
          Don&apos;t have an account?
        </Text>
        <Link href={{ pathname: '/register', params: { role } }}>
          <Text style={[styles.linkText, { color: c.accent }]}>Create one</Text>
        </Link>
      </View>
      <Text
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
        style={[styles.linkText, styles.switchRole, { color: c.inkMuted }]}
        accessibilityRole="button"
      >
        {role === 'caretaker' ? 'Not a caretaker? Go back' : 'Are you a caretaker? Go back'}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, paddingBottom: spacing.xxl, paddingTop: spacing.xxl },
  wordmark: { fontSize: typography.display.fontSize, fontWeight: '700', letterSpacing: -0.5 },
  tagline: { fontSize: typography.body.fontSize },
  form: { gap: spacing.lg },
  inlineLink: { alignSelf: 'flex-start' },
  linkText: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'center',
    marginTop: 'auto',
    paddingTop: spacing.xxl,
  },
  footerText: { fontSize: typography.caption.fontSize },
  switchRole: { paddingTop: spacing.lg, textAlign: 'center' },
});
