import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { logout } from '@/features/auth/authService';
import { describeAuthError } from '@/features/auth/errors';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { spacing, typography } from '@/theme/tokens';

export default function ProfileScreen() {
  const c = useTheme();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function confirmSignOut() {
    Alert.alert('Sign out?', 'You will need to sign in again to use SafeHer.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: onSignOut },
    ]);
  }

  async function onSignOut() {
    setBusy(true);
    setError(null);
    try {
      await logout();
    } catch (err) {
      setError(describeAuthError(err));
      setBusy(false);
    }
  }

  return (
    <Screen scroll>
      <Text style={[styles.title, { color: c.ink }]}>Profile</Text>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}

        {profile ? null : (
          <Banner
            tone="warning"
            message="Your profile details could not be loaded. You may be offline — your account is still signed in."
          />
        )}

        <Card title="Account">
          <Field label="Name" value={profile?.name || user?.displayName || '—'} />
          <Field label="Email" value={profile?.email || user?.email || '—'} />
          <Field label="Phone" value={profile?.phone || '—'} />
          <Field
            label="Member since"
            value={
              profile?.createdAt
                ? new Date(profile.createdAt).toLocaleDateString()
                : '—'
            }
          />
        </Card>

        <Button
          label="Edit profile"
          onPress={() => router.push('/profile/edit')}
        />

        <Button
          label="Sign out"
          variant="secondary"
          onPress={confirmSignOut}
          loading={busy}
        />
      </View>
    </Screen>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.fieldValue, { color: c.ink }]} selectable>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: typography.title.fontSize, fontWeight: '700', paddingBottom: spacing.xl },
  body: { gap: spacing.lg },
  field: { flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between' },
  fieldLabel: { fontSize: typography.body.fontSize },
  fieldValue: { flexShrink: 1, fontSize: typography.body.fontSize, fontWeight: '600', textAlign: 'right' },
});
