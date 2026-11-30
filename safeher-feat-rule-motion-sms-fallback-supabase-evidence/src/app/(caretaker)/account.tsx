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
import { useCaretakerStore } from '@/store/caretakerStore';
import { spacing, typography } from '@/theme/tokens';

export default function CaretakerAccountScreen() {
  const c = useTheme();
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const pushEnabled = useCaretakerStore((s) => s.pushEnabled);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function confirmSignOut() {
    Alert.alert(
      'Sign out?',
      'While signed out you will not receive emergency alerts from the people you look after.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: onSignOut },
      ]
    );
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
      <Text style={[styles.title, { color: c.ink }]}>Account</Text>
      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}
        <Card title="Caretaker account">
          <Field label="Name" value={profile?.name || user?.displayName || '—'} />
          <Field label="Email" value={profile?.email || user?.email || '—'} />
          <Field label="Phone" value={profile?.phone || '—'} />
          <Field
            label="Emergency alerts"
            value={pushEnabled === null ? 'Set up when you link to someone' : pushEnabled ? 'On' : 'Off'}
          />
        </Card>
        <Button label="Sign out" variant="danger" onPress={confirmSignOut} loading={busy} />
      </View>
    </Screen>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.value, { color: c.ink }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: typography.title.fontSize, fontWeight: '700', paddingBottom: spacing.xl },
  body: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between' },
  label: { fontSize: typography.caption.fontSize },
  value: { flexShrink: 1, fontSize: typography.caption.fontSize, fontWeight: '600', textAlign: 'right' },
});
