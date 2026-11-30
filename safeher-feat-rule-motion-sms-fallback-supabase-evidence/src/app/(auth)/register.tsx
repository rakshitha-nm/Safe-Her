import { Link, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { register } from '@/features/auth/authService';
import { describeAuthError } from '@/features/auth/errors';
import { parseRole } from '@/features/auth/roles';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { spacing, typography } from '@/theme/tokens';
import {
  isValid,
  PHONE_COUNTRY_CODE,
  PHONE_NATIONAL_LENGTH,
  toNationalPhoneDigits,
  validateEmail,
  validateName,
  validatePassword,
  validatePasswordConfirmation,
  validatePhone,
} from '@/utils/validation';

type FieldErrors = Record<'name' | 'email' | 'phone' | 'password' | 'confirm', string | null>;

const NO_ERRORS: FieldErrors = {
  name: null,
  email: null,
  phone: null,
  password: null,
  confirm: null,
};

export default function RegisterScreen() {
  const c = useTheme();
  const role = parseRole(useLocalSearchParams<{ role?: string }>().role);
  const setExpectedRole = useAuthStore((s) => s.setExpectedRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>(NO_ERRORS);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);

  async function onSubmit() {
    const next: FieldErrors = {
      name: validateName(name),
      email: validateEmail(email),
      phone: validatePhone(phone),
      password: validatePassword(password),
      confirm: validatePasswordConfirmation(password, confirm),
    };
    setErrors(next);
    setFormError(null);
    if (!isValid(next)) return;

    setBusy(true);
    try {
      // Set first: the auth listener fires the moment the account exists, before
      // the profile carrying the role has been written.
      setExpectedRole(role);
      await register({ name, email, phone, password, role });
      // The auth listener fires the moment the account exists, which is before
      // the profile document has been written — so the first read finds nothing.
      // Re-read now that the write has completed, otherwise the new user's name
      // is missing until the app is restarted.
      await refreshProfile();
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
        <Text style={[styles.title, { color: c.ink }]}>
          {role === 'caretaker' ? 'Create a caretaker account' : 'Create your account'}
        </Text>
        <Text style={[styles.subtitle, { color: c.inkMuted }]}>
          {role === 'caretaker'
            ? 'After signing up, ask her for the invite code shown in her SafeHer app to link your dashboard to her account.'
            : 'Your mobile number is used to identify you to your trusted contacts during an emergency.'}
        </Text>
      </View>

      <View style={styles.form}>
        {formError ? <Banner tone="error" message={formError} /> : null}

        <TextField
          label="Full name"
          value={name}
          onChangeText={setName}
          error={errors.name}
          placeholder="Your name"
          autoCapitalize="words"
          autoComplete="name"
        />
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoComplete="email"
        />
        <TextField
          label="Mobile number"
          value={phone}
          onChangeText={(v) => setPhone(toNationalPhoneDigits(v))}
          error={errors.phone}
          placeholder="9876543210"
          keyboardType="number-pad"
          autoComplete="tel"
          prefix={PHONE_COUNTRY_CODE}
          maxLength={PHONE_NATIONAL_LENGTH}
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          placeholder="At least 8 characters"
          secure
          autoComplete="new-password"
        />
        <TextField
          label="Confirm password"
          value={confirm}
          onChangeText={setConfirm}
          error={errors.confirm}
          placeholder="Re-enter your password"
          secure
          autoComplete="new-password"
          onSubmitEditing={onSubmit}
        />

        <Button label="Create account" onPress={onSubmit} loading={busy} />
      </View>

      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: c.inkMuted }]}>
          Already have an account?
        </Text>
        <Link href={{ pathname: '/login', params: { role } }} replace>
          <Text style={[styles.linkText, { color: c.accent }]}>Sign in</Text>
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm, paddingBottom: spacing.xl, paddingTop: spacing.xl },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  subtitle: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  form: { gap: spacing.lg },
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    justifyContent: 'center',
    marginTop: 'auto',
    paddingTop: spacing.xxl,
  },
  footerText: { fontSize: typography.caption.fontSize },
  linkText: { fontSize: typography.caption.fontSize, fontWeight: '600' },
});
