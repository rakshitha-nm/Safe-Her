import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { alertableContacts } from '@/features/contacts/contactsService';
import { formatCoordinates } from '@/features/location/locationService';
import { composeAlertMessage } from '@/features/notifications/alertMessage';
import { sendSmsAlert } from '@/features/notifications/smsDispatch';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useContactsStore } from '@/store/contactsStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import { useRecordingStore } from '@/store/recordingStore';
import { formatRecordingLength } from '@/features/evidence/recordingConfig';
import type { Palette } from '@/theme/tokens';
import { radius, spacing, typography } from '@/theme/tokens';

export default function ActiveEmergencyScreen() {
  const c = useTheme();
  const event = useEmergencyStore((s) => s.activeEvent);
  const alert = useEmergencyStore((s) => s.alert);
  const storeError = useEmergencyStore((s) => s.error);
  const cancelPendingAlert = useEmergencyStore((s) => s.cancelPendingAlert);
  const sendAlertNow = useEmergencyStore((s) => s.sendAlertNow);
  const markContactsNotified = useEmergencyStore((s) => s.markContactsNotified);
  const resolveActive = useEmergencyStore((s) => s.resolveActive);
  const contacts = useContactsStore((s) => s.contacts);
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);

  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const recording = useRecordingStore((s) => s);

  const targets = alertableContacts(contacts);
  const userName = profile?.name || user?.displayName || 'A SafeHer user';

  // Recomputed from the deadline rather than decremented, so backgrounding the
  // app cannot freeze the countdown while the real timer keeps running.
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (alert.status !== 'scheduled' || !alert.sendsAt) return;
    const tick = () =>
      setRemaining(Math.max(0, Math.ceil((alert.sendsAt! - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [alert.status, alert.sendsAt]);

  if (!event) {
    return (
      <Screen>
        <View style={styles.gap}>
          <Banner tone="info" message="There is no active emergency." />
          <Button label="Back to home" variant="secondary" onPress={() => router.replace('/')} />
        </View>
      </Screen>
    );
  }

  async function onComposeSms() {
    if (!event) return;
    setSending(true);
    setNotice(null);
    const outcome = await sendSmsAlert(targets, composeAlertMessage(event, userName));
    setSending(false);

    if (outcome.status === 'sent') {
      await markContactsNotified(outcome.contactIds);
      setNotice(`Message handed to your messaging app for ${outcome.contactIds.length} contact(s).`);
    } else if (outcome.status === 'cancelled') {
      setNotice('You closed the message without sending.');
    } else {
      setNotice(outcome.reason);
    }
  }

  function onResolve() {
    Alert.alert('Mark yourself safe?', 'This ends the emergency and records the time.', [
      { text: 'Not yet', style: 'cancel' },
      {
        text: "I'm safe",
        onPress: async () => {
          await resolveActive();
          router.replace('/emergency/completed');
        },
      },
    ]);
  }

  return (
    <Screen scroll>
      <View style={[styles.banner, { backgroundColor: c.critical }]}>
        <Ionicons name="warning" size={26} color={c.onCritical} />
        <View style={styles.bannerText}>
          <Text style={[styles.bannerTitle, { color: c.onCritical }]}>Emergency active</Text>
          <Text style={[styles.bannerMeta, { color: c.onCritical }]}>
            Started {new Date(event.createdAt).toLocaleTimeString()}
          </Text>
        </View>
      </View>

      <View style={styles.body}>
        {storeError ? <Banner tone="error" message={storeError} /> : null}
        {notice ? <Banner tone="info" message={notice} /> : null}

        {/* Alerting — the automatic path, with the only chance to stop it. */}
        {alert.status === 'scheduled' ? (
          <View style={[styles.alertPanel, { backgroundColor: c.criticalSoft, borderColor: c.critical }]}>
            <Text style={[styles.alertTitle, { color: c.critical }]}>
              Messaging {targets.length} contact{targets.length === 1 ? '' : 's'} in {remaining}s
            </Text>
            <Text style={[styles.panelMeta, { color: c.inkMuted }]}>
              A text message cannot be recalled. Cancel now if this was a mistake.
            </Text>
            <Button label="Cancel — do not send" variant="secondary" large onPress={cancelPendingAlert} />
            <Button label="Send now" variant="danger" onPress={() => void sendAlertNow()} />
          </View>
        ) : (
          <View style={[styles.panel, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text style={[styles.panelLabel, { color: c.inkMuted }]}>TRUSTED CONTACTS</Text>
            <Text style={[styles.panelValue, { color: alertTone(alert.status, c) }]}>
              {alertLabel(alert.status, targets.length)}
            </Text>
            {alert.detail ? (
              <Text style={[styles.panelMeta, { color: c.inkMuted }]}>{alert.detail}</Text>
            ) : null}
          </View>
        )}

        <View style={[styles.panel, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Text style={[styles.panelLabel, { color: c.inkMuted }]}>YOUR LOCATION</Text>
          {event.location ? (
            <>
              <Text style={[styles.panelValue, { color: c.ink }]}>
                {formatCoordinates(event.location)}
              </Text>
              {event.location.accuracy !== null ? (
                <Text style={[styles.panelMeta, { color: c.inkMuted }]}>
                  Accurate to about {Math.round(event.location.accuracy)} m
                </Text>
              ) : null}
              {event.locationTrack.length > 1 ? (
                <Text style={[styles.panelMeta, { color: c.safe }]}>
                  Live tracking — {event.locationTrack.length} positions recorded, and
                  sent to your contacts as they are captured.
                </Text>
              ) : null}
            </>
          ) : event.locationFailure ? (
            <Text style={[styles.panelValue, { color: c.caution }]}>
              Unavailable — {event.locationFailure.toLowerCase().replace(/_/g, ' ')}
            </Text>
          ) : (
            <Text style={[styles.panelMeta, { color: c.inkMuted }]}>Getting your location…</Text>
          )}
        </View>

        {recording.state !== 'idle' ? (
          <View style={[styles.panel, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text style={[styles.panelLabel, { color: c.inkMuted }]}>AUDIO RECORDING</Text>
            <Text style={[styles.panelValue, { color: recordingTone(recording.state, c) }]}>
              {recordingLabel(recording.state)}
              {recording.state === 'recording' ? `  ${formatRecordingLength(recording.elapsed)}` : ''}
            </Text>
            <Text style={[styles.panelMeta, { color: c.inkMuted }]}>
              {recording.state === 'recording'
                ? 'Recording for the whole emergency. It stops and is saved to this device when you mark yourself safe.'
                : 'Started only after this emergency was confirmed. Nothing was recorded beforehand.'}
            </Text>
            {recording.error ? (
              <Text style={[styles.panelMeta, { color: c.caution }]}>{recording.error}</Text>
            ) : null}
          </View>
        ) : null}

        {targets.length === 0 ? (
          <Banner
            tone="warning"
            message="You have no contacts marked for alerts, so there is nobody to message. Add one from the Contacts tab."
          />
        ) : alert.status !== 'scheduled' && alert.status !== 'sent' ? (
          <>
            <Button
              label={`Open messaging app for ${targets.length} contact${targets.length === 1 ? '' : 's'}`}
              variant="danger"
              large
              loading={sending}
              onPress={onComposeSms}
            />
            <Text style={[styles.disclosure, { color: c.inkMuted }]}>
              Use this if automatic sending did not work. It opens your messaging
              app with the alert ready, and you press send.
            </Text>
          </>
        ) : null}

        <Button label="I'm safe — end emergency" variant="secondary" large onPress={onResolve} />
      </View>
    </Screen>
  );
}

function alertLabel(status: string, targetCount: number): string {
  switch (status) {
    case 'awaitingLocation':
      return 'Waiting for your location…';
    case 'sending':
      return 'Sending messages…';
    case 'sent':
      return 'Messages sent';
    case 'partial':
      return 'Some messages failed';
    case 'cancelled':
      return 'Sending cancelled';
    case 'denied':
      return 'No permission to send SMS';
    case 'unsupported':
      return 'Automatic sending unavailable';
    case 'failed':
      return 'Automatic sending failed';
    case 'noContacts':
      return 'No contacts to alert';
    default:
      return targetCount > 0 ? 'Not sent yet' : 'No contacts to alert';
  }
}

function alertTone(status: string, c: Palette): string {
  if (status === 'sent') return c.safe;
  if (status === 'sending') return c.ink;
  if (status === 'failed') return c.critical;
  if (status === 'partial' || status === 'denied' || status === 'unsupported') return c.caution;
  return c.ink;
}

function recordingLabel(state: string): string {
  switch (state) {
    case 'starting':
      return 'Starting...';
    case 'recording':
      return 'Recording';
    case 'saving':
      return 'Saving...';
    case 'saved':
      return 'Saved to this device';
    case 'denied':
      return 'Microphone permission denied';
    case 'failed':
      return 'Recording failed';
    default:
      return '';
  }
}

function recordingTone(state: string, c: Palette): string {
  if (state === 'recording') return c.critical;
  if (state === 'saved') return c.safe;
  if (state === 'denied' || state === 'failed') return c.caution;
  return c.ink;
}

const styles = StyleSheet.create({
  banner: {
    alignItems: 'center',
    borderRadius: radius.md,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.xl,
    padding: spacing.lg,
  },
  bannerText: { flex: 1, gap: 2 },
  bannerTitle: { fontSize: typography.title.fontSize, fontWeight: '700' },
  bannerMeta: { fontSize: typography.caption.fontSize, opacity: 0.9 },
  body: { gap: spacing.lg },
  gap: { gap: spacing.lg },
  panel: { borderRadius: radius.md, borderWidth: 1, gap: spacing.xs, padding: spacing.lg },
  alertPanel: { borderRadius: radius.md, borderWidth: 2, gap: spacing.md, padding: spacing.lg },
  alertTitle: { fontSize: typography.title.fontSize, fontWeight: '700' },
  panelLabel: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
  panelValue: { fontSize: typography.heading.fontSize, fontWeight: '600' },
  panelMeta: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  disclosure: { fontSize: typography.caption.fontSize, lineHeight: 19 },
});
