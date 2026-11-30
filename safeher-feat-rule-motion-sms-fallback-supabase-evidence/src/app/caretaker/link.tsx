import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { InviteError, redeemInvite } from '@/features/caretakers/caretakerService';
import { normaliseInviteCode } from '@/features/caretakers/inviteCode';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { spacing, typography } from '@/theme/tokens';

export default function LinkScreen() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const name = useAuthStore((s) => s.profile?.name || s.user?.displayName || '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [linkedTo, setLinkedTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    const normalised = normaliseInviteCode(code);
    if (!normalised) {
      setError('Codes are 8 letters and numbers, like ABCD-2345.');
      return;
    }
    if (!uid) return;
    setBusy(true);
    setError(null);
    try {
      const linked = await redeemInvite(normalised, uid, name);
      setLinkedTo(linked.ownerName);
    } catch (err) {
      setError(
        err instanceof InviteError
          ? err.message
          : 'Could not link. Check your connection, or ask her for a new code.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll keyboardAware>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Link to someone</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {linkedTo ? (
          <>
            <Banner
              tone="success"
              message={`You are now ${linkedTo}'s caretaker. You will be alerted if she has an emergency.`}
            />
            <Button label="Go to dashboard" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text style={[styles.hint, { color: c.inkMuted }]}>
              In her SafeHer app she opens Contacts → Invite a caretaker. Enter the
              code it shows. Each code works once, for 15 minutes.
            </Text>
            {error ? <Banner tone="error" message={error} /> : null}
            <TextField
              label="Invite code"
              value={code}
              onChangeText={setCode}
              placeholder="ABCD-2345"
              autoCapitalize="characters"
              maxLength={9}
              onSubmitEditing={onSubmit}
            />
            <Button label="Link" onPress={onSubmit} loading={busy} />
          </>
        )}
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
  close: { fontSize: typography.body.fontSize, fontWeight: '600' },
  body: { gap: spacing.lg },
  hint: { fontSize: typography.caption.fontSize, lineHeight: 19 },
});
