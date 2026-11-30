import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import {
  languageAvailability,
  languagesNeedingAttention,
  type LanguageStatus,
} from '@/features/voice/languageAvailability';
import type { VoiceAvailability, VoicePrediction } from '@/features/voice/types';
import { voiceModel } from '@/features/voice/voiceModel';
import { DEFAULT_FUSION_CONFIG } from '@/features/threat/config';
import { useTheme } from '@/hooks/useTheme';
import { useSettingsStore } from '@/store/settingsStore';
import { LANGUAGE_LABELS, type LanguageCode } from '@/types/settings';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Voice availability probe and live keyword test.
 *
 * This screen is the Phase 6 spike: locale support and on-device recognition
 * vary by device and by which language packs are installed, so they are measured
 * here rather than assumed from documentation.
 */
const LANGUAGE_STATUS_LABELS: Record<LanguageStatus, string> = {
  ready: 'ready',
  needsDownload: 'online only — pack missing',
  onlineOnly: 'online only — no offline pack exists',
  unsupported: 'not supported',
  unknown: 'not reported',
};

export default function VoiceDebugScreen() {
  const c = useTheme();
  const languages = useSettingsStore((s) => s.settings.voiceLanguages);
  const [availability, setAvailability] = useState<VoiceAvailability | null>(null);
  const [listening, setListening] = useState(false);
  const [detections, setDetections] = useState<VoicePrediction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [probing, setProbing] = useState(true);

  useEffect(() => {
    void voiceModel.probe().then((result) => {
      setAvailability(result);
      setProbing(false);
    });
    return () => {
      void voiceModel.stop();
    };
  }, []);

  useEffect(() => {
    const offPrediction = voiceModel.subscribe((prediction) =>
      setDetections((prev) => [prediction, ...prev].slice(0, 8))
    );
    const offError = voiceModel.onError((message) => {
      setError(message);
      setListening(false);
    });
    return () => {
      offPrediction();
      offError();
    };
  }, []);

  async function toggle() {
    setError(null);
    if (listening) {
      await voiceModel.stop();
      setListening(false);
    } else {
      setDetections([]);
      await voiceModel.start({ languages, preferOnDevice: true });
      setListening(voiceModel.isListening);
    }
  }

  // Same policy Settings uses, so the two screens can never disagree about
  // whether a language works on this phone.
  const needsAttention = languagesNeedingAttention(languages, availability);

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Voice detection</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}

        {availability && !availability.recognitionAvailable ? (
          <Banner
            tone="warning"
            message={
              availability.blockedReason ??
              'This device has no speech recogniser, so voice detection cannot run.'
            }
          />
        ) : null}

        {availability && !availability.continuousSupported ? (
          <Banner
            tone="warning"
            message={`Android ${availability.androidApiLevel} does not support continuous recognition. Listening restarts after each phrase, so short gaps are unavoidable.`}
          />
        ) : null}

        {needsAttention.map((entry) => (
          <Banner key={entry.language} tone="warning" message={entry.message ?? ''} />
        ))}

        <Card title="Device capability">
          <Row label="Recogniser available" value={yesNo(availability?.recognitionAvailable)} />
          <Row label="On-device recognition" value={yesNo(availability?.onDeviceSupported)} />
          <Row label="Continuous listening" value={yesNo(availability?.continuousSupported)} />
          <Row
            label="Android API level"
            value={availability?.androidApiLevel ? String(availability.androidApiLevel) : '—'}
          />
          <Row
            label="Locales reported"
            value={probing ? 'checking…' : String(availability?.supportedLocales.length ?? 0)}
          />
          <Row
            label="Locales installed"
            value={probing ? 'checking…' : String(availability?.installedLocales.length ?? 0)}
          />
          <Row
            label="Listening in"
            value={listening ? (voiceModel.currentLanguage ?? '—') : 'not listening'}
            tone={listening ? c.safe : c.inkMuted}
          />
          <Row
            label="Language handling"
            value={
              languages.length < 2
                ? 'single language'
                : voiceModel.rotatesLanguages
                  ? `rotating every 7s`
                  : 'device auto-switch'
            }
          />
        </Card>

        <Card title="Your languages">
          {languages.map((language: LanguageCode) => {
            const status = languageAvailability(language, availability).status;
            return (
              <Row
                key={language}
                label={LANGUAGE_LABELS[language]}
                value={LANGUAGE_STATUS_LABELS[status]}
                tone={status === 'ready' ? c.safe : status === 'unknown' ? c.inkMuted : c.caution}
              />
            );
          })}
        </Card>

        <Button
          label={listening ? 'Stop listening' : 'Start listening'}
          variant={listening ? 'secondary' : 'primary'}
          onPress={toggle}
          disabled={availability !== null && !availability.recognitionAvailable}
        />

        <Card title="Detections">
          {detections.length === 0 ? (
            <Text style={[styles.hint, { color: c.inkMuted }]}>
              {listening
                ? 'Listening. Say one of your distress keywords to test it.'
                : 'Nothing detected yet.'}
            </Text>
          ) : (
            detections.map((d, i) => {
              // A detection only matters if its score clears the fusion floor.
              // Showing the raw match without this once hid a bug where every
              // score was zero: the screen looked healthy while nothing fired.
              const counts = d.score >= DEFAULT_FUSION_CONFIG.modalityFloor;
              return (
                <View key={i} style={[styles.detection, { borderColor: c.line }]}>
                  <Text style={[styles.keyword, { color: c.critical }]}>
                    {d.keyword} · {d.language} · {d.supporting ? 'supporting' : d.exact ? 'verbatim' : 'tolerated'}
                  </Text>
                  <Text style={[styles.hint, { color: c.inkMuted }]}>
                    heard &ldquo;{d.transcript}&rdquo;
                  </Text>
                  <Text style={[styles.hint, { color: counts ? c.safe : c.critical }]}>
                    score {d.score.toFixed(2)} —{' '}
                    {counts
                      ? d.exact && !d.supporting
                        ? 'counts as evidence, would start the countdown'
                        : 'counts as evidence, needs corroboration to escalate'
                      : `below the ${DEFAULT_FUSION_CONFIG.modalityFloor} floor, ignored by fusion`}
                  </Text>
                </View>
              );
            })
          )}
        </Card>

        <Text style={[styles.hint, { color: c.inkMuted }]}>
          What you say is matched against your keyword list on this device and
          then discarded. Transcripts are never uploaded, stored, or included in
          an alert.
        </Text>
      </View>
    </Screen>
  );
}

function yesNo(value: boolean | undefined): string {
  if (value === undefined) return '—';
  return value ? 'yes' : 'no';
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: tone ?? c.ink }]}>{value}</Text>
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
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { fontSize: typography.caption.fontSize },
  rowValue: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  hint: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  detection: {
    borderRadius: radius.sm,
    borderWidth: 1,
    gap: 2,
    padding: spacing.sm,
  },
  keyword: { fontSize: typography.body.fontSize, fontWeight: '700' },
});
