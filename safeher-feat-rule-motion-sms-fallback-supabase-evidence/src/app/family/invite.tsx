import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import {
  cancelInvite,
  createInvite,
  type Invite,
} from '@/features/caretakers/caretakerService';
import { formatInviteCode } from '@/features/caretakers/inviteCode';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useGuardiansStore } from '@/store/guardiansStore';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Shows a one-use code a caretaker types into their own SafeHer app.
 *
 * The code is withdrawn when she leaves this screen without it being used, so a
 * code read out once and forgotten cannot be redeemed later by someone else.
 */
export default function InviteCaretakerScreen() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const name = useAuthStore((s) => s.profile?.name || s.user?.displayName || '');
  const guardians = useGuardiansStore((s) => s.guardians);

  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  // Who was already linked when the screen opened, so a new arrival stands out.
  const [linkedBefore] = useState(() => new Set(guardians.map((g) => g.guardianUid)));
  const current = useRef<Invite | null>(null);

  /** Swaps any outstanding code for a fresh one. */
  const issue = useCallback(
    () => {
      if (!uid) return Promise.resolve(null);
      if (current.current) void cancelInvite(current.current.code);
      return createInvite(uid, name).then((next) => {
        current.current = next;
        return next;
      });
    },
    [uid, name]
  );

  const settle = useCallback((pending: Promise<Invite | null>, alive: () => boolean) => {
    pending.then(
      (next) => {
        if (!alive()) return;
        if (next) setInvite(next);
        setError(null);
        setBusy(false);
      },
      () => {
        if (!alive()) return;
        setError('Could not create an invite. Check your connection and try again.');
        setBusy(false);
      }
    );
  }, []);

  function regenerate() {
    setBusy(true);
    settle(issue(), () => true);
  }

  useEffect(() => {
    let alive = true;
    settle(issue(), () => alive);
    return () => {
      alive = false;
      if (current.current) void cancelInvite(current.current.code);
    };
  }, [issue, settle]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // The moment the caretaker redeems the code, their link appears here.
  const newlyLinked = guardians.find((g) => !linkedBefore.has(g.guardianUid));
  useEffect(() => {
    // A used invite cannot be redeemed again, and deleting it is only tidying.
    if (newlyLinked) current.current = null;
  }, [newlyLinked]);

  const remaining = invite ? Math.max(0, Math.round((invite.expiresAt - now) / 1000)) : 0;
  const expired = invite !== null && remaining === 0;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Invite a caretaker</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}

        {newlyLinked ? (
          <Banner tone="success" message={`${newlyLinked.guardianName} is now your caretaker.`} />
        ) : null}

        <Card title="1 · They install SafeHer">
          <Text style={[styles.hint, { color: c.inkMuted }]}>
            On their phone they choose “I&apos;m a caretaker” and create an account.
          </Text>
        </Card>

        <Card title="2 · They enter this code">
          <Text
            style={[styles.code, { color: expired ? c.inkMuted : c.ink, borderColor: c.line }]}
            selectable
            accessibilityLabel={invite ? `Invite code ${invite.code.split('').join(' ')}` : 'Creating code'}
          >
            {invite ? formatInviteCode(invite.code) : '····-····'}
          </Text>
          <Text style={[styles.hint, { color: expired ? c.caution : c.inkMuted }]}>
            {!invite
              ? 'Creating a code…'
              : expired
                ? 'This code has expired.'
                : `Works once. Expires in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}.`}
          </Text>
          {invite && !expired ? (
            <Button
              label="Share code"
              variant="secondary"
              onPress={() =>
                void Share.share({
                  message: `Join me on SafeHer as my caretaker. Choose "I'm a caretaker", sign up, then enter this code: ${formatInviteCode(invite.code)} (valid 15 minutes).`,
                })
              }
            />
          ) : null}
          <Button
            label={expired ? 'Create a new code' : 'Create a different code'}
            variant={expired ? 'primary' : 'ghost'}
            loading={busy}
            onPress={regenerate}
          />
        </Card>

        <Banner
          tone="warning"
          message="Only share this with someone you trust. A caretaker can see your emergencies, your location during them, and play your recordings. You can remove them at any time from Contacts."
        />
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
  code: {
    borderRadius: radius.md,
    borderWidth: 1,
    fontSize: 34,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    letterSpacing: 4,
    paddingVertical: spacing.lg,
    textAlign: 'center',
  },
});
