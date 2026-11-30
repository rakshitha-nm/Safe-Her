import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { sensorMonitor } from '@/features/sensors/sensorService';
import { monitoringService } from '@/features/threat/monitoringService';
import { deviceId, newSessionId } from '@/features/training/trainingService';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useTrainingStore } from '@/store/trainingStore';
import type { SensorSample } from '@/types/sensor';
import {
  MIN_SESSION_SAMPLES,
  TRAINING_LABELS,
  TRAINING_LABEL_DESCRIPTIONS,
  type TrainingLabel,
  type TrainingSession,
} from '@/types/training';
import { radius, spacing, typography } from '@/theme/tokens';
import { SAMPLE_RATE_HZ } from '@/utils/constants';

/** Names this screen's claim on the sensors and its pause on detection. */
const TRAINING_PAUSE = 'training';

/**
 * Training mode.
 *
 * Replaces the old single-file "Share CSV" flow. Recordings are kept as labelled
 * sessions on the device and uploaded as a set, because the training pipeline
 * splits by session and subject — losing that grouping would make a
 * leakage-free split impossible.
 */
export default function TrainingScreen() {
  const c = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);

  const [subject, setSubject] = useState('');
  const [label, setLabel] = useState<TrainingLabel>('NORMAL');
  const [recording, setRecording] = useState(false);
  const [count, setCount] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  // Session data lives in a store like every other data concern in this app.
  // Loading it into component state from an effect would also mean calling
  // setState during an effect body, which cascades renders.
  const sessions = useTrainingStore((s) => s.sessions);
  const loading = useTrainingStore((s) => s.loading);
  const uploading = useTrainingStore((s) => s.uploading);
  const progress = useTrainingStore((s) => s.progress);
  const storeError = useTrainingStore((s) => s.error);
  const notice = useTrainingStore((s) => s.notice);
  const load = useTrainingStore((s) => s.load);
  const record = useTrainingStore((s) => s.record);
  const remove = useTrainingStore((s) => s.remove);
  const upload = useTrainingStore((s) => s.upload);
  const summary = useTrainingStore((s) => s.summary)();

  const samples = useRef<SensorSample[]>([]);
  const startedAt = useRef(0);
  const error = localError ?? storeError;

  useEffect(() => {
    if (uid) void load(uid);
  }, [uid, load]);

  // Training means deliberately staging falls and struggles, so automatic
  // detection is paused for as long as this screen is open — between takes as
  // well as during them.
  useEffect(() => {
    monitoringService.pause(TRAINING_PAUSE);
    return () => {
      sensorMonitor.stop(TRAINING_PAUSE);
      monitoringService.resume(TRAINING_PAUSE);
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const unsubscribe = sensorMonitor.subscribe((sample) => {
      samples.current.push(sample);
    });
    const timer = setInterval(() => setCount(samples.current.length), 200);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [recording]);

  async function start() {
    setLocalError(null);
    if (!subject.trim()) {
      setLocalError('Enter who is performing the action. The split is made by subject.');
      return;
    }
    samples.current = [];
    setCount(0);
    startedAt.current = Date.now();
    if (await sensorMonitor.start(TRAINING_PAUSE)) setRecording(true);
    else setLocalError('Could not start the accelerometer on this device.');
  }

  async function stop() {
    sensorMonitor.stop(TRAINING_PAUSE);
    setRecording(false);

    const captured = samples.current;
    if (!uid) return;

    if (captured.length < MIN_SESSION_SAMPLES) {
      setLocalError(
        `Only ${captured.length} samples. At least ${MIN_SESSION_SAMPLES} (about ${Math.ceil(MIN_SESSION_SAMPLES / SAMPLE_RATE_HZ)}s) are needed for a usable window.`
      );
      return;
    }

    await record(
      {
        id: newSessionId(),
        userId: uid,
        label,
        subject: subject.trim(),
        deviceId: deviceId(),
        createdAt: startedAt.current,
        durationMs: Date.now() - startedAt.current,
        sampleCount: captured.length,
      },
      captured
    );
  }

  function confirmDelete(session: TrainingSession) {
    Alert.alert('Delete session?', `${session.label} · ${session.sampleCount} samples`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (uid) void remove(uid, session.id);
        },
      },
    ]);
  }

  async function sendToPc() {
    setLocalError(null);
    if (uid) await upload(uid);
  }

  const pending = sessions.length - summary.uploaded;
  const seconds = count / SAMPLE_RATE_HZ;

  return (
    <Screen scroll keyboardAware>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Training mode</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        <Banner
          tone="info"
          message="Automatic detection is paused while training mode is open, so staged falls and struggles will not raise an alert. It resumes when you close this screen. The SOS button still works."
        />
        {error ? <Banner tone="error" message={error} /> : null}
        {notice ? <Banner tone="success" message={notice} /> : null}

        <TextField
          label="Subject"
          value={subject}
          onChangeText={setSubject}
          placeholder="e.g. s01"
          editable={!recording}
        />
        <Text style={[styles.note, { color: c.inkMuted }]}>
          One id per person. Recordings from the same person must never land on
          both sides of the train/test split, or the reported accuracy measures
          memorisation rather than generalisation.
        </Text>

        <Card title="Action to record">
          <View style={styles.labels}>
            {TRAINING_LABELS.map((option) => {
              const selected = option === label;
              return (
                <Pressable
                  key={option}
                  onPress={() => setLabel(option)}
                  disabled={recording}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled: recording }}
                  style={[
                    styles.labelChip,
                    {
                      backgroundColor: selected ? c.accentSoft : c.surfaceAlt,
                      borderColor: selected ? c.accent : c.line,
                      opacity: recording && !selected ? 0.4 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[styles.labelChipText, { color: selected ? c.accent : c.inkMuted }]}
                  >
                    {option.replace(/_/g, ' ').toLowerCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.note, { color: c.inkMuted }]}>
            {TRAINING_LABEL_DESCRIPTIONS[label]}
          </Text>
        </Card>

        {recording ? (
          <View style={[styles.recording, { backgroundColor: c.criticalSoft, borderColor: c.critical }]}>
            <Text style={[styles.recordingTitle, { color: c.critical }]}>
              Recording {label.replace(/_/g, ' ').toLowerCase()}
            </Text>
            <Text style={[styles.recordingStat, { color: c.ink }]}>
              {count} samples · {seconds.toFixed(1)}s
            </Text>
          </View>
        ) : null}

        <Button
          label={recording ? 'Stop and save' : 'Start recording'}
          variant={recording ? 'danger' : 'primary'}
          large
          onPress={recording ? stop : start}
        />

        <Card title="Dataset on this device">
          <Row label="Sessions" value={String(summary.sessions)} />
          <Row label="Samples" value={summary.samples.toLocaleString()} />
          <Row label="Subjects" value={summary.subjects.length > 0 ? summary.subjects.join(', ') : '—'} />
          <Row label="Sent to PC" value={`${summary.uploaded} of ${summary.sessions}`} />
          {Object.entries(summary.byLabel).map(([name, n]) => (
            <Row key={name} label={name.replace(/_/g, ' ').toLowerCase()} value={String(n)} muted />
          ))}
        </Card>

        <Button
          label={
            uploading
              ? progress
                ? `Sending… chunk ${progress.uploadedChunks}/${progress.totalChunks}`
                : 'Sending…'
              : pending > 0
                ? `Send ${pending} session(s) to PC`
                : 'Send to PC'
          }
          onPress={sendToPc}
          loading={uploading}
          disabled={sessions.length === 0}
        />
        <Text style={[styles.note, { color: c.inkMuted }]}>
          Uploads to your own Firestore account, where the PC pipeline downloads
          it. Nothing is shared with anyone else.
        </Text>

        <Card title="Recorded sessions">
          {loading ? (
            <ActivityIndicator color={c.accent} />
          ) : sessions.length === 0 ? (
            <EmptyState
              icon="albums-outline"
              title="No sessions yet"
              message="Record at least 30 seconds per action, from three or more people."
            />
          ) : (
            <View style={styles.sessionList}>
              {sessions.map((session) => (
                <View key={session.id} style={[styles.session, { borderColor: c.line }]}>
                  <View style={styles.sessionBody}>
                    <Text style={[styles.sessionLabel, { color: c.ink }]}>
                      {session.label.replace(/_/g, ' ').toLowerCase()} · {session.subject}
                    </Text>
                    <Text style={[styles.note, { color: c.inkMuted }]}>
                      {session.sampleCount} samples · {(session.durationMs / 1000).toFixed(1)}s ·{' '}
                      {new Date(session.createdAt).toLocaleString()}
                    </Text>
                    <Text
                      style={[
                        styles.status,
                        { color: session.status === 'UPLOADED' ? c.safe : c.caution },
                      ]}
                    >
                      {session.status}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => confirmDelete(session)}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${session.label} session`}
                    hitSlop={8}
                  >
                    <Ionicons name="trash-outline" size={18} color={c.critical} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </Card>
      </View>
    </Screen>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: muted ? c.inkMuted : c.ink }]}>{value}</Text>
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
  note: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  labelChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  labelChipText: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  recording: { borderRadius: radius.md, borderWidth: 2, gap: spacing.xs, padding: spacing.lg },
  recordingTitle: { fontSize: typography.heading.fontSize, fontWeight: '700' },
  recordingStat: { fontSize: typography.body.fontSize, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { fontSize: typography.caption.fontSize },
  rowValue: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  sessionList: { gap: spacing.sm },
  session: {
    alignItems: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
  },
  sessionBody: { flex: 1, gap: 2 },
  sessionLabel: { fontSize: typography.body.fontSize, fontWeight: '600' },
  status: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
});
