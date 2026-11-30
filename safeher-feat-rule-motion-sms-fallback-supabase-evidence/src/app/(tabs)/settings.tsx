import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Toggle } from '@/components/Toggle';
import {
  directSmsSupported,
  listSimCards,
  requestSendSmsPermission,
  type SimCard,
} from '@/features/notifications/directSms';
import {
  languageAvailability,
  languagesNeedingAttention,
  MANUAL_INSTALL_HINT,
} from '@/features/voice/languageAvailability';
import type { VoiceAvailability } from '@/features/voice/types';
import { voiceModel } from '@/features/voice/voiceModel';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import {
  AUTO_SEND_DELAY_OPTIONS,
  LOCATION_UPDATE_OPTIONS,
  LANGUAGE_LABELS,
  VERIFICATION_SECONDS_OPTIONS,
  type LanguageCode,
} from '@/types/settings';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

const ALL_LANGUAGES = Object.keys(LANGUAGE_LABELS) as LanguageCode[];

export default function SettingsScreen() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const settings = useSettingsStore((s) => s.settings);
  const error = useSettingsStore((s) => s.error);
  const update = useSettingsStore((s) => s.update);

  // Listed up front so a dual-SIM problem is visible before an emergency, not
  // discovered from a "Generic failure" during one.
  const [sims, setSims] = useState<SimCard[]>([]);
  useEffect(() => {
    if (settings.autoSendSms) void listSimCards().then(setSims);
  }, [settings.autoSendSms]);

  /**
   * What this device can actually hear.
   *
   * Probed here rather than assumed, because a language chip that lights up
   * while the phone has no speech pack for it is indistinguishable from one
   * that works — and the difference only shows up as nothing happening during
   * an emergency.
   */
  const [voice, setVoice] = useState<VoiceAvailability | null>(null);
  const [packBusy, setPackBusy] = useState<LanguageCode | null>(null);
  const [packNotice, setPackNotice] = useState<string | null>(null);

  useEffect(() => {
    void voiceModel.probe().then(setVoice);
  }, []);

  const needsAttention = languagesNeedingAttention(settings.voiceLanguages, voice);

  async function installPack(code: LanguageCode) {
    setPackBusy(code);
    setPackNotice(null);
    const result = await voiceModel.downloadLanguagePack(code);
    setPackNotice(`${LANGUAGE_LABELS[code]}: ${result.message}`);
    // Re-read availability either way: a pack that arrived should clear its own
    // warning without the user having to guess whether it worked.
    setVoice(voiceModel.lastAvailability);
    setPackBusy(null);
  }

  function change<K extends keyof typeof settings>(key: K, value: (typeof settings)[K]) {
    if (uid) void update(uid, { [key]: value } as never);
  }

  /**
   * Enabling automatic texting asks for SEND_SMS at that moment, so the system
   * prompt arrives with the context that explains why it is needed. The setting
   * only turns on if permission is actually granted — otherwise it would look
   * enabled while silently falling back to the composer.
   */
  async function toggleAutoSend(next: boolean) {
    if (!next) {
      change('autoSendSms', false);
      return;
    }

    if (!directSmsSupported()) {
      Alert.alert(
        'Not available in this build',
        'Automatic sending needs a development build that includes the SMS module. Rebuild your development client to enable it.'
      );
      return;
    }

    const granted = await requestSendSmsPermission();
    if (!granted) {
      Alert.alert(
        'Permission needed',
        'Without permission to send SMS, SafeHer will keep opening your messaging app for you to press send.'
      );
      return;
    }
    change('autoSendSms', true);
  }

  function toggleLanguage(code: LanguageCode) {
    const selected = settings.voiceLanguages.includes(code);
    // Never allow the last language to be removed: voice detection with no
    // language configured would appear enabled but could never fire.
    if (selected && settings.voiceLanguages.length === 1) return;
    change(
      'voiceLanguages',
      selected
        ? settings.voiceLanguages.filter((l) => l !== code)
        : [...settings.voiceLanguages, code]
    );
  }

  return (
    <Screen scroll>
      <Text style={[styles.title, { color: c.ink }]}>Settings</Text>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}

        <Banner
          tone="info"
          message="Manual SOS is always available and cannot be switched off. These settings only affect automatic detection."
        />

        <Card title="Detection">
          <Toggle
            label="Motion detection"
            description="Watch for falls, sudden movement and struggle-like motion."
            value={settings.motionDetectionEnabled}
            onValueChange={(v) => change('motionDetectionEnabled', v)}
          />
          <View style={[styles.divider, { backgroundColor: c.line }]} />
          <Toggle
            label="Voice detection"
            description="Listen for distress keywords in the languages selected below."
            value={settings.voiceDetectionEnabled}
            onValueChange={(v) => change('voiceDetectionEnabled', v)}
          />
        </Card>

        <Card title="Verification countdown">
          <Text style={[styles.description, { color: c.inkMuted }]}>
            How long you have to cancel before an automatic emergency is confirmed.
            Longer is safer against false alarms; shorter reaches help sooner.
          </Text>
          <SegmentedControl
            options={VERIFICATION_SECONDS_OPTIONS}
            value={settings.verificationSeconds}
            onChange={(v) => change('verificationSeconds', v)}
            formatLabel={(v) => `${v}s`}
            accessibilityLabel="Verification countdown length"
          />
        </Card>

        <Card title="Voice languages">
          <Text style={[styles.description, { color: c.inkMuted }]}>
            Keywords are matched in the languages you select. Availability depends
            on your device.
          </Text>
          <View style={styles.chips}>
            {ALL_LANGUAGES.map((code) => {
              const selected = settings.voiceLanguages.includes(code);
              const isLast = selected && settings.voiceLanguages.length === 1;
              const status = languageAvailability(code, voice).status;
              // Flagged on the chip as well as in the message below, so the
              // problem is attached to the thing the user just tapped.
              const flagged =
                selected && (status === 'unsupported' || status === 'needsDownload');
              return (
                <Pressable
                  key={code}
                  onPress={() => toggleLanguage(code)}
                  disabled={isLast}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected, disabled: isLast }}
                  accessibilityLabel={
                    flagged
                      ? `${LANGUAGE_LABELS[code]}, speech pack not installed`
                      : LANGUAGE_LABELS[code]
                  }
                  style={[
                    styles.chip,
                    {
                      backgroundColor: flagged
                        ? c.cautionSoft
                        : selected
                          ? c.accentSoft
                          : c.surfaceAlt,
                      borderColor: flagged ? c.caution : selected ? c.accent : c.line,
                      opacity: isLast ? 0.6 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: flagged ? c.caution : selected ? c.accent : c.inkMuted },
                    ]}
                  >
                    {LANGUAGE_LABELS[code]}
                    {flagged ? '  ⚠' : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* The whole point of this block: a language that cannot be heard must
              say so here, where it was chosen, not fail silently in an emergency. */}
          {needsAttention.map((entry) => (
            <View key={entry.language} style={styles.packNotice}>
              <Banner
                tone={entry.status === 'onlineOnly' ? 'info' : 'warning'}
                message={entry.message ?? ''}
              />
              {entry.status === 'onlineOnly' ? null : entry.canDownload ? (
                <Button
                  label={`Install ${LANGUAGE_LABELS[entry.language]} speech pack`}
                  variant="secondary"
                  loading={packBusy === entry.language}
                  onPress={() => void installPack(entry.language)}
                />
              ) : (
                <Text style={[styles.description, { color: c.inkMuted }]}>
                  Add it under {MANUAL_INSTALL_HINT}
                </Text>
              )}
            </View>
          ))}

          {packNotice ? <Banner tone="info" message={packNotice} /> : null}
        </Card>

        <Card title="Alerting">
          <Toggle
            label="Send messages automatically"
            description="Text your contacts the moment an emergency is confirmed, without opening your messaging app."
            value={settings.autoSendSms}
            onValueChange={(v) => void toggleAutoSend(v)}
          />
          <Text style={[styles.description, { color: c.inkMuted }]}>
            {settings.autoSendSms
              ? 'Messages go out on their own whenever an emergency is confirmed — including a manual SOS. Standard SMS charges apply.'
              : 'SafeHer will open your messaging app with the alert ready, and you press send.'}
          </Text>

          {settings.autoSendSms ? (
            <>
              <Text style={[styles.description, { color: c.inkMuted }]}>
                Wait this long before sending. A sent message cannot be recalled,
                and a manual SOS has no other confirmation step — this is the only
                chance to stop an accidental one.
              </Text>
              <SegmentedControl
                options={AUTO_SEND_DELAY_OPTIONS}
                value={settings.autoSendDelaySeconds}
                onChange={(v) => change('autoSendDelaySeconds', v)}
                formatLabel={(v) => (v === 0 ? 'Instant' : `${v}s`)}
                accessibilityLabel="Delay before messages are sent"
              />

              <Text style={[styles.description, { color: c.inkMuted }]}>
                While an emergency is running, SafeHer records your location every
                10 seconds and texts it to the contacts it already alerted, so
                they can follow you in real time. At 10 s that is about six
                messages a minute per contact, and normal SMS charges apply —
                choose a slower interval or Off if you would rather not.
              </Text>
              {sims.length > 1 ? (
                <Text style={[styles.description, { color: c.caution }]}>
                  This phone has {sims.length} SIMs ({sims.map((s) => s.carrierName).join(', ')}).
                  If a message fails on one SIM, SafeHer automatically retries it on each
                  of them. Setting a default SIM for SMS in Android settings avoids the delay.
                </Text>
              ) : null}

              <SegmentedControl
                options={LOCATION_UPDATE_OPTIONS}
                value={settings.locationUpdateSeconds}
                onChange={(v) => change('locationUpdateSeconds', v)}
                formatLabel={(v) => (v === 0 ? 'Off' : `${v}s`)}
                accessibilityLabel="How often to send location updates"
              />
            </>
          ) : null}
        </Card>

        <Card title="Privacy">
          <Toggle
            label="Share location with contacts"
            description="Include your coordinates in the alert. Your location is still recorded on your device either way."
            value={settings.shareLocationWithContacts}
            onValueChange={(v) => change('shareLocationWithContacts', v)}
          />
          <View style={[styles.divider, { backgroundColor: c.line }]} />
          <Toggle
            label="Record audio evidence"
            description="Capture a short clip only after an emergency is confirmed. Nothing is recorded before that."
            value={settings.captureAudioEvidence}
            onValueChange={(v) => change('captureAudioEvidence', v)}
          />
        </Card>

        <Card title="Your data">
          <Text style={[styles.description, { color: c.inkMuted }]}>
            What SafeHer collects, what it never collects, and how to delete it.
          </Text>
          <Button
            label="Privacy and your data"
            variant="secondary"
            onPress={() => router.push('/privacy')}
          />
        </Card>

        <Card title="Diagnostics">
          <Text style={[styles.description, { color: c.inkMuted }]}>
            Live accelerometer and gyroscope readings, plus the sample-delivery
            statistics used to measure what happens when the app is backgrounded.
          </Text>
          <Button
            label="Open sensor debug"
            variant="secondary"
            onPress={() => router.push('/debug/sensors')}
          />
          <Button
            label="Training mode"
            variant="secondary"
            onPress={() => router.push('/debug/training')}
          />
          <Button
            label="Test voice detection"
            variant="secondary"
            onPress={() => router.push('/debug/voice')}
          />
          <Button
            label="Inference monitor"
            variant="secondary"
            onPress={() => router.push('/debug/inference')}
          />
          <Button
            label="Detection log and false-alarm rate"
            variant="secondary"
            onPress={() => router.push('/debug/detection-log')}
          />
        </Card>

        <Text style={[styles.footnote, { color: c.inkMuted }]}>
          Detection settings are saved now and take effect as each detector is
          built: voice detection arrives in Phase 6.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: typography.title.fontSize, fontWeight: '700', paddingBottom: spacing.xl },
  body: { gap: spacing.lg },
  description: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  divider: { height: StyleSheet.hairlineWidth },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  packNotice: { gap: spacing.sm },
  chip: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
  },
  chipText: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  footnote: { fontSize: typography.caption.fontSize, lineHeight: 19 },
});
