import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EmergencyButton } from '@/components/EmergencyButton';
import { EventCard } from '@/components/EventCard';
import { Screen } from '@/components/Screen';
import { Toggle } from '@/components/Toggle';
import { alertableContacts } from '@/features/contacts/contactsService';
import { isEmergencyOpen } from '@/features/emergency/machine';
import { monitoringService } from '@/features/threat/monitoringService';
import { useLocationReadiness } from '@/hooks/useLocationReadiness';
import { useMonitoring } from '@/hooks/useMonitoring';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useContactsStore } from '@/store/contactsStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import { radius, spacing, typography } from '@/theme/tokens';

export default function HomeScreen() {
  const c = useTheme();
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const contacts = useContactsStore((s) => s.contacts);
  const machine = useEmergencyStore((s) => s.machine);
  const history = useEmergencyStore((s) => s.history);
  const trigger = useEmergencyStore((s) => s.trigger);
  const error = useEmergencyStore((s) => s.error);

  const [busy, setBusy] = useState(false);

  // Reading the clock during render is impure, so the quiet countdown is ticked.
  const [quietSeconds, setQuietSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setQuietSeconds(Math.ceil(monitoringService.quietRemainingMs() / 1000)),
      500
    );
    return () => clearInterval(timer);
  }, []);
  const { monitoring, starting, capability, assessment, safetyError, start, stop } =
    useMonitoring();

  // Raises the system dialog once per session when location is off or denied.
  const location = useLocationReadiness();

  const displayName = profile?.name || user?.displayName || 'there';
  const alertTargets = alertableContacts(contacts).length;
  const emergencyOpen = isEmergencyOpen(machine);
  const recent = history.slice(0, 2);

  async function onSos() {
    if (!user) return;
    setBusy(true);
    const event = await trigger({ userId: user.uid, triggerType: 'MANUAL_SOS' });
    setBusy(false);
    if (event) router.push('/emergency/active');
  }

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.wordmark, { color: c.ink }]}>SafeHer</Text>
        <Text style={[styles.greeting, { color: c.inkMuted }]}>Signed in as {displayName}.</Text>
      </View>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}

        {emergencyOpen ? (
          <View style={[styles.activeBlock, { backgroundColor: c.criticalSoft, borderColor: c.critical }]}>
            <Text style={[styles.activeTitle, { color: c.critical }]}>Emergency in progress</Text>
            <Button
              label="Open emergency"
              variant="danger"
              onPress={() => router.push('/emergency/active')}
            />
          </View>
        ) : (
          <EmergencyButton onPress={onSos} disabled={busy} />
        )}

        {alertTargets === 0 ? (
          <Banner
            tone="warning"
            message="No contacts are set to be alerted. An SOS will still be recorded, but there is nobody to message."
          />
        ) : null}

        {safetyError ? <Banner tone="warning" message={safetyError} /> : null}

        {!location.checking && !location.readiness.ready ? (
          <View
            style={[styles.locationPrompt, { backgroundColor: c.cautionSoft, borderColor: c.caution }]}
          >
            <Text style={[styles.locationTitle, { color: c.caution }]}>
              {location.copy.title}
            </Text>
            <Text style={[styles.locationBody, { color: c.inkMuted }]}>
              {location.readiness.problem === 'servicesOff'
                ? 'Location is switched off, so an emergency alert cannot say where you are.'
                : 'SafeHer cannot access your location, so an alert cannot say where you are.'}
            </Text>
            <Button
              label={location.copy.actionLabel}
              variant="secondary"
              onPress={() => void location.resolve()}
            />
          </View>
        ) : null}

        <View style={[styles.statusBlock, { backgroundColor: c.surface, borderColor: c.line }]}>
          <View style={styles.statusHeader}>
            <View
              style={[styles.dot, { backgroundColor: monitoring ? c.safe : c.inkMuted }]}
            />
            <Text style={[styles.statusValue, { color: monitoring ? c.safe : c.inkMuted }]}>
              {monitoring ? 'ACTIVE' : 'INACTIVE'}
            </Text>
          </View>

          <Toggle
            label="Automatic detection"
            description="Watch for abnormal motion and distress keywords while SafeHer is open. Your choice is remembered — SafeHer resumes it next time you open the app."
            value={monitoring}
            onValueChange={() => (monitoring ? void stop() : void start())}
            disabled={starting}
          />

          <View style={[styles.divider, { backgroundColor: c.line }]} />

          <StatusRow label="Manual SOS" value="Ready" tone={c.safe} />
          <StatusRow
            label="Trusted contacts"
            value={alertTargets > 0 ? `${alertTargets} will be alerted` : 'None'}
            tone={alertTargets > 0 ? c.safe : c.caution}
          />
          <StatusRow
            label="Location"
            value={location.readiness.ready ? 'Ready' : location.copy.title}
            tone={location.readiness.ready ? c.safe : c.caution}
          />
          <StatusRow
            label="Motion detection"
            value={detectorStatus(capability?.motionAvailable, capability?.motionReason)}
            tone={capability?.motionAvailable ? c.safe : c.caution}
          />
          <StatusRow
            label="Voice detection"
            value={detectorStatus(capability?.voiceAvailable, capability?.voiceReason)}
            tone={capability?.voiceAvailable ? c.safe : c.caution}
          />
          {quietSeconds > 0 ? (
            <StatusRow
              label="Detection"
              value={`Paused ${quietSeconds}s after cancel`}
              tone={c.caution}
            />
          ) : null}
          {assessment ? (
            <StatusRow
              label="Current threat level"
              value={`${assessment.level} (${assessment.score.toFixed(2)})`}
              tone={assessment.level === 'NORMAL' ? c.safe : c.caution}
            />
          ) : null}
        </View>

        {monitoring ? (
          <Text style={[styles.disclaimer, { color: c.inkMuted }]}>
            Detection runs while SafeHer is on screen. Android does not deliver
            sensor readings to a backgrounded app, so leaving SafeHer or locking
            the phone stops motion and voice detection — the SOS button always
            works.
          </Text>
        ) : (
          <Button
            label="Set up Safe Mode"
            variant="secondary"
            onPress={() => router.push('/safe-mode')}
          />
        )}

        {monitoring && capability && !capability.canEscalateAutomatically ? (
          <Banner
            tone="warning"
            message={
              'Voice detection is not running, so nothing can trigger automatically. Motion alone needs corroboration before it can raise an alert. ' +
              [capability.motionReason, capability.voiceReason].filter(Boolean).join(' ')
            }
          />
        ) : null}

        {recent.length > 0 ? (
          <View style={styles.recent}>
            <Text style={[styles.sectionLabel, { color: c.inkMuted }]}>RECENT EVENTS</Text>
            {recent.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onPress={() => router.push(`/event/${event.id}`)}
              />
            ))}
          </View>
        ) : null}

        <Text style={[styles.disclaimer, { color: c.inkMuted }]}>
          SafeHer is an academic prototype. Automatic detection cannot guarantee
          that an emergency will be identified, and you should never rely on this
          app as your only means of personal safety.
        </Text>
      </View>
    </Screen>
  );
}


/** Short status for a detector, or the reason it is not running. */
function detectorStatus(available: boolean | undefined, reason: string | null | undefined): string {
  if (available) return 'Active';
  if (available === undefined) return 'Not started';
  if (!reason) return 'Unavailable';
  if (reason.includes('switched off')) return 'Off in settings';
  if (reason.includes('No motion model')) return 'No model trained';
  if (reason.includes('development build')) return 'Needs dev build';
  return 'Unavailable';
}

function StatusRow({ label, value, tone }: { label: string; value: string; tone: string }) {
  const c = useTheme();
  return (
    <View style={styles.statusRow}>
      <Text style={[styles.statusLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.statusRowValue, { color: tone }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, paddingBottom: spacing.xl },
  wordmark: { fontSize: typography.display.fontSize, fontWeight: '700', letterSpacing: -0.5 },
  greeting: { fontSize: typography.body.fontSize },
  body: { gap: spacing.lg },
  activeBlock: { borderRadius: radius.md, borderWidth: 1, gap: spacing.md, padding: spacing.lg },
  locationPrompt: { borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  locationTitle: { fontSize: typography.heading.fontSize, fontWeight: '700' },
  locationBody: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  activeTitle: { fontSize: typography.heading.fontSize, fontWeight: '700' },
  statusBlock: { borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  statusHeader: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, paddingBottom: spacing.xs },
  dot: { borderRadius: radius.pill, height: 8, width: 8 },
  statusValue: { fontSize: typography.bodyStrong.fontSize, fontWeight: '600' },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between' },
  statusLabel: { fontSize: typography.caption.fontSize },
  statusRowValue: { fontSize: typography.caption.fontSize, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: spacing.xs },
  recent: { gap: spacing.sm },
  sectionLabel: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
  disclaimer: { fontSize: typography.caption.fontSize, lineHeight: 19 },
});
