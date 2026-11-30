import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { updateUserProfile } from '@/features/auth/authService';
import { describeAuthError } from '@/features/auth/errors';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { spacing, typography } from '@/theme/tokens';
import {
  isValid,
  PHONE_COUNTRY_CODE,
  PHONE_NATIONAL_LENGTH,
  toNationalPhoneDigits,
  validateName,
  validatePhone,
} from '@/utils/validation';

export default function EditProfileScreen() {
  const c = useTheme();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);

  const [name, setName] = useState(profile?.name ?? user?.displayName ?? '');
  const [phone, setPhone] = useState(toNationalPhoneDigits(profile?.phone ?? ''));
  const [errors, setErrors] = useState<{ name: string | null; phone: string | null }>({
    name: null,
    phone: null,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSave() {
    if (!user) return;
    const next = { name: validateName(name), phone: validatePhone(phone) };
    setErrors(next);
    setFormError(null);
    if (!isValid(next)) return;

    setBusy(true);
    try {
      await updateUserProfile(user.uid, { name, phone });
      await refreshProfile();
      router.back();
    } catch (error) {
      setFormError(describeAuthError(error));
      setBusy(false);
    }
  }

  return (
    <Screen scroll keyboardAware>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Edit profile</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.cancel, { color: c.accent }]}>Cancel</Text>
        </Pressable>
      </View>

      <View style={styles.form}>
        {formError ? <Banner tone="error" message={formError} /> : null}

        <TextField
          label="Full name"
          value={name}
          onChangeText={setName}
          error={errors.name}
          autoCapitalize="words"
        />
        <TextField
          label="Mobile number"
          value={phone}
          onChangeText={(v) => setPhone(toNationalPhoneDigits(v))}
          error={errors.phone}
          placeholder="9876543210"
          keyboardType="number-pad"
          prefix={PHONE_COUNTRY_CODE}
          maxLength={PHONE_NATIONAL_LENGTH}
        />
        <TextField
          label="Email"
          value={profile?.email ?? user?.email ?? ''}
          onChangeText={() => {}}
          editable={false}
        />
        <Text style={[styles.note, { color: c.inkMuted }]}>
          Your email is how you sign in, so it cannot be changed here.
        </Text>

        <Button label="Save changes" onPress={onSave} loading={busy} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: spacing.xl,
  },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  cancel: { fontSize: typography.body.fontSize, fontWeight: '600' },
  form: { gap: spacing.lg },
  note: { fontSize: typography.caption.fontSize, marginTop: -spacing.sm },
});
