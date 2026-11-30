import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { requestLocationPermission } from '@/features/location/locationService';
import { requestNotificationPermission } from '@/features/notifications/localNotifications';
import { sensorMonitor } from '@/features/sensors/sensorService';
import { voiceModel } from '@/features/voice/voiceModel';
import { useTheme } from '@/hooks/useTheme';
import { radius, spacing, typography } from '@/theme/tokens';

type PermissionKey = 'sensors' | 'microphone' | 'location' | 'notifications';
type PermissionState = 'unknown' | 'granted' | 'denied' | 'unavailable';

interface PermissionRow {
  key: PermissionKey;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  /** Why it is needed, in the user's terms — never "required by the app". */
  why: string;
  request: () => Promise<boolean>;
}

/**
 * Safe Mode setup.
 *
 * Permissions are requested here, one at a time, each next to the reason it is
 * needed — never all at once on launch, where a wall of prompts with no context
 * gets denied and cannot easily be recovered from.
 */
export default function SafeModeScreen() {
  const c = useTheme();
  const [states, setStates] = useState<Record<PermissionKey, PermissionState>>({
    sensors: 'unknown',
    microphone: 'unknown',
    location: 'unknown',
    notifications: 'unknown',
  });
  const [busy, setBusy] = useState<PermissionKey | null>(null);

  useEffect(() => {
    void sensorMonitor.checkAvailability().then((availability) =>
      setStates((s) => ({
        ...s,
        sensors: availability.accelerometer ? 'granted' : 'unavailable',
      }))
    );
  }, []);

  const rows: PermissionRow[] = [
    {
      key: 'sensors',
      icon: 'walk-outline',
      title: 'Motion sensors',
      why: 'Reads the accelerometer and gyroscope to recognise falls and struggle-like movement. Nothing is uploaded — sensor data stays in memory and is overwritten continuously.',
      request: async () => (await sensorMonitor.checkAvailability()).accelerometer,
    },
    {
      key: 'microphone',
      icon: 'mic-outline',
      title: 'Microphone',
      why: 'Listens for the distress keywords you have chosen. What you say is matched on this device and discarded — no audio is uploaded unless you switch on evidence recording, and then only after an emergency is confirmed.',
      request: () => voiceModel.requestPermissions(),
    },
    {
      key: 'location',
      icon: 'location-outline',
      title: 'Location',
      why: 'Records where an emergency happened so your contacts know where to go. Read only when an emergency is triggered, never tracked in the background.',
      request: requestLocationPermission,
    },
    {
      key: 'notifications',
      icon: 'notifications-outline',
      title: 'Notifications',
      why: 'Shows the countdown if a possible emergency is detected while you are in another app, so you can cancel it.',
      request: requestNotificationPermission,
    },
  ];

  async function grant(row: PermissionRow) {
    setBusy(row.key);
    const granted = await row.request();
    setStates((s) => ({ ...s, [row.key]: granted ? 'granted' : 'denied' }));
    setBusy(null);
  }

  async function grantAll() {
    for (const row of rows) {
      if (states[row.key] !== 'granted') await grant(row);
    }
  }

  const allGranted = rows.every((r) => states[r.key] === 'granted');

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Enable Safe Mode</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        <Text style={[styles.intro, { color: c.inkMuted }]}>
          SafeHer asks for four things. Each is used only for what is described
          here, and you can grant them one at a time.
        </Text>

        {rows.map((row) => {
          const state = states[row.key];
          const tone =
            state === 'granted' ? c.safe : state === 'denied' ? c.critical : c.inkMuted;
          return (
            <View
              key={row.key}
              style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}
            >
              <View style={styles.cardHead}>
                <Ionicons name={row.icon} size={20} color={tone} />
                <Text style={[styles.cardTitle, { color: c.ink }]}>{row.title}</Text>
                <Text style={[styles.state, { color: tone }]}>
                  {state === 'granted'
                    ? 'ALLOWED'
                    : state === 'denied'
                      ? 'DENIED'
                      : state === 'unavailable'
                        ? 'NOT ON THIS DEVICE'
                        : ''}
                </Text>
              </View>
              <Text style={[styles.why, { color: c.inkMuted }]}>{row.why}</Text>
              {state !== 'granted' && state !== 'unavailable' ? (
                <Button
                  label={state === 'denied' ? 'Try again' : 'Allow'}
                  variant="secondary"
                  onPress={() => void grant(row)}
                  loading={busy === row.key}
                />
              ) : null}
            </View>
          );
        })}

        {allGranted ? (
          <Banner tone="success" message="Safe Mode is ready. Start monitoring from the home screen." />
        ) : (
          <Button label="Allow all" onPress={() => void grantAll()} loading={busy !== null} />
        )}

        {/* The platform boundary, stated where the user is turning the feature
            on — not buried in documentation. */}
        <View style={[styles.limitation, { backgroundColor: c.cautionSoft, borderColor: c.caution }]}>
          <Text style={[styles.limitationTitle, { color: c.caution }]}>
            What Safe Mode cannot do
          </Text>
          <Text style={[styles.why, { color: c.inkMuted }]}>
            Android does not deliver sensor readings to an app that is not on
            screen, and SafeHer contains no background service that could change
            that. Detection runs while SafeHer is open. If you leave the app or
            lock the phone, motion and voice detection stop, and only the manual
            SOS button remains — it always works.
          </Text>
        </View>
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
  intro: { fontSize: typography.body.fontSize, lineHeight: 22 },
  card: { borderRadius: radius.md, borderWidth: 1, gap: spacing.sm, padding: spacing.lg },
  cardHead: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  cardTitle: { flex: 1, fontSize: typography.heading.fontSize, fontWeight: '600' },
  state: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  why: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  limitation: { borderRadius: radius.md, borderWidth: 1, gap: spacing.xs, padding: spacing.lg },
  limitationTitle: { fontSize: typography.bodyStrong.fontSize, fontWeight: '700' },
});
