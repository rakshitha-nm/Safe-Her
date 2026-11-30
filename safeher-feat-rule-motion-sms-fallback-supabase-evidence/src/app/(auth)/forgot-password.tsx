import { Link } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { sendPasswordReset } from '@/features/auth/authService';
import { describeAuthError } from '@/features/auth/errors';
import { useTheme } from '@/hooks/useTheme';
import { spacing, typography } from '@/theme/tokens';
import { validateEmail } from '@/utils/validation';

export default function ForgotPasswordScreen() {
  const c = useTheme();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    const problem = validateEmail(email);
    setEmailError(problem);
    setFormError(null);
    if (problem) return;

    setBusy(true);
    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (error) {
      setFormError(describeAuthError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll keyboardAware>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Reset your password</Text>
        <Text style={[styles.subtitle, { color: c.inkMuted }]}>
          We&apos;ll email you a link to set a new password.
        </Text>
      </View>

      <View style={styles.form}>
        {sent ? (
          <Banner
            tone="success"
            message={
              `If an account exists for ${email.trim()}, a reset link is on its way. ` +
              `Check your spam folder if it does not arrive within a few minutes.`
            }
          />
        ) : null}
        {formError ? <Banner tone="error" message={formError} /> : null}

        <TextField
          label="Email"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setSent(false);
          }}
          error={emailError}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoComplete="email"
          onSubmitEditing={onSubmit}
        />

        <Button
          label={sent ? 'Send again' : 'Send reset link'}
          onPress={onSubmit}
          loading={busy}
        />
      </View>

      <View style={styles.footer}>
        <Link href="/login" replace>
          <Text style={[styles.linkText, { color: c.accent }]}>Back to sign in</Text>
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm, paddingBottom: spacing.xl, paddingTop: spacing.xxl },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  subtitle: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  form: { gap: spacing.lg },
  footer: { alignItems: 'center', marginTop: 'auto', paddingTop: spacing.xxl },
  linkText: { fontSize: typography.caption.fontSize, fontWeight: '600' },
});
