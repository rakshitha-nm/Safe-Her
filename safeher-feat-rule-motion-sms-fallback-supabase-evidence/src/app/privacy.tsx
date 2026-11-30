import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { isDeletable } from '@/features/evidence/deletionPolicy';
import {
  clearLocalData,
  deleteAllContacts,
  deleteEmergencyHistory,
} from '@/features/evidence/privacyService';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import { spacing, typography } from '@/theme/tokens';

export default function PrivacyScreen() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const history = useEmergencyStore((s) => s.history);
  const loadHistory = useEmergencyStore((s) => s.loadHistory);

  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reading the clock during render is impure, so the reference time is held in
  // state and ticked. A minute is plenty: eligibility turns over at 24 hours.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const deletable = useMemo(
    () => history.filter((e) => isDeletable(e, now)).length,
    [history, now]
  );
  const withheld = history.length - deletable;

  function confirmDeleteHistory() {
    Alert.alert(
      'Delete emergency history?',
      `${deletable} event${deletable === 1 ? '' : 's'} and any audio evidence will be permanently removed.` +
        (withheld > 0
          ? `\n\n${withheld} event${withheld === 1 ? '' : 's'} cannot be deleted yet — events stay for 24 hours after being closed.`
          : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: runDeleteHistory },
      ]
    );
  }

  async function runDeleteHistory() {
    if (!uid) return;
    setBusy(true);
    setNotice(null);
    try {
      const summary = await deleteEmergencyHistory(uid, history);
      await loadHistory(uid);
      setNotice(
        `Deleted ${summary.deleted} event(s).` +
          (summary.withheld > 0 ? ` ${summary.withheld} held until 24 hours after closing.` : '') +
          (summary.failed > 0 ? ` ${summary.failed} could not be deleted.` : '')
      );
    } catch {
      setNotice('Could not delete your history. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  function confirmDeleteContacts() {
    Alert.alert('Remove all contacts?', 'Nobody will be alerted in an emergency.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove all',
        style: 'destructive',
        onPress: async () => {
          if (!uid) return;
          setBusy(true);
          try {
            const count = await deleteAllContacts(uid);
            setNotice(`Removed ${count} contact(s).`);
          } catch {
            setNotice('Could not remove your contacts.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  async function runClearLocal() {
    if (!uid) return;
    setBusy(true);
    try {
      await clearLocalData(uid);
      await loadHistory(uid);
      setNotice('Local history cleared from this device.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Privacy</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {notice ? <Banner tone="info" message={notice} /> : null}

        <Card title="What SafeHer never does">
          <Bullet text="Upload microphone audio while monitoring. Speech is matched against your keyword list on this device and discarded." />
          <Bullet text="Upload raw sensor data. Accelerometer and gyroscope readings stay in memory and are overwritten continuously." />
          <Bullet text="Track your location in the background. Location is read only when an emergency is triggered." />
          <Bullet text="Send your model scores or transcripts to your SMS contacts. They receive who, when and where — nothing else." />
        </Card>

        <Card title="What is stored">
          <Bullet text="Your profile: name, email, phone number." />
          <Bullet text="Your trusted contacts." />
          <Bullet text="Your safety settings." />
          <Bullet text="Emergency events: time, location, what triggered them, and which contacts were alerted." />
          <Bullet text="Audio evidence — only if you switch it on, and only after an emergency is confirmed." />
        </Card>

        <Card title="Where it is stored">
          <Text style={[styles.body_text, { color: c.inkMuted }]}>
            Emergency events are written to this device first, then copied to your
            Firebase account. Security rules restrict every document and file to
            you, plus any caretakers you have linked.
          </Text>
        </Card>

        <Card title="Caretakers">
          <Text style={[styles.body_text, { color: c.inkMuted }]}>
            A caretaker you invite from Contacts can see your emergency events —
            when, where, what triggered them and the detection scores — and play
            their recordings. They cannot see your contacts or settings, cannot
            change anything, and lose access the moment you remove them.
          </Text>
        </Card>

        <Card title="Your data">
          <Text style={[styles.body_text, { color: c.inkMuted }]}>
            {history.length === 0
              ? 'No emergency events are stored.'
              : `${history.length} event(s) stored, of which ${deletable} can be deleted now.`}
          </Text>
          <Text style={[styles.body_text, { color: c.inkMuted }]}>
            Events can be deleted 24 hours after they are closed. The delay exists
            so that someone who takes your unlocked phone cannot erase the record
            of what just happened.
          </Text>
          <Button
            label="Delete emergency history"
            variant="danger"
            onPress={confirmDeleteHistory}
            disabled={busy || deletable === 0}
          />
          <Button
            label="Remove all contacts"
            variant="secondary"
            onPress={confirmDeleteContacts}
            disabled={busy}
          />
          <Button
            label="Clear local copy on this device"
            variant="secondary"
            onPress={runClearLocal}
            disabled={busy}
          />
        </Card>

        <Text style={[styles.footnote, { color: c.inkMuted }]}>
          Deleting your account itself is not offered in the app, because removing
          every subcollection reliably needs a server-side function. See
          docs/privacy.md.
        </Text>
      </View>
    </Screen>
  );
}

function Bullet({ text }: { text: string }) {
  const c = useTheme();
  return (
    <View style={styles.bullet}>
      <Text style={[styles.bulletDot, { color: c.accent }]}>•</Text>
      <Text style={[styles.body_text, { color: c.inkMuted }]}>{text}</Text>
    </View>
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
  body_text: { flex: 1, fontSize: typography.caption.fontSize, lineHeight: 19 },
  bullet: { flexDirection: 'row', gap: spacing.sm },
  bulletDot: { fontSize: typography.caption.fontSize },
  footnote: { fontSize: typography.caption.fontSize, lineHeight: 19 },
});
