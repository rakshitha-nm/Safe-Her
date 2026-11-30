import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EvidencePlayer } from '@/components/EvidencePlayer';
import { Screen } from '@/components/Screen';
import {
  describeStatus,
  describeTrigger,
  formatCoordinate,
  formatDuration,
  pointMapsUrl,
  routeMapsUrl,
  summariseTrack,
} from '@/features/emergency/eventSummary';
import { distanceBetween } from '@/features/notifications/alertMessage';
import { useTheme } from '@/hooks/useTheme';
import { useContactsStore } from '@/store/contactsStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import type { EmergencyEvent } from '@/types/emergency';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Everything recorded about one emergency.
 *
 * Includes the model's own output — predicted action, confidence, model version.
 * That detail is deliberately absent from what contacts receive, but the person
 * it happened to is entitled to see exactly why their phone raised an alarm.
 */
export default function EventDetailScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();

  const contacts = useContactsStore((s) => s.contacts);

  // Read straight from the store rather than the database. History is loaded at
  // launch and refreshed whenever the History tab is opened, and the emergency
  // in progress lives in `activeEvent` — so an id that is in neither is genuinely
  // not on this device. Fetching it asynchronously would only add a loading
  // state and a redundant read.
  const event = useEmergencyStore(
    (s): EmergencyEvent | null =>
      s.history.find((e) => e.id === id) ??
      (s.activeEvent?.id === id ? s.activeEvent : null)
  );

  const [now, setNow] = useState(() => Date.now());

  // Only ticks for an emergency that is still running.
  useEffect(() => {
    if (event?.resolvedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [event?.resolvedAt]);

  if (!event) {
    return (
      <Screen>
        <View style={styles.gap}>
          <Banner tone="warning" message="That emergency is no longer stored on this device." />
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  const resolved = event.status === 'RESOLVED' || event.status === 'CANCELLED';
  const accent = resolved ? c.safe : c.critical;
  const track = summariseTrack(event.locationTrack, distanceBetween);
  const route = routeMapsUrl(event.locationTrack);
  const lastLocation = event.location;

  const notified = event.notifiedContactIds.map(
    (contactId) => contacts.find((contact) => contact.id === contactId)?.name ?? 'Removed contact'
  );

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>Emergency detail</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.close, { color: c.accent }]}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        <View style={[styles.summary, { backgroundColor: c.surface, borderColor: accent }]}>
          <Text style={[styles.status, { color: accent }]}>{describeStatus(event.status)}</Text>
          <Text style={[styles.trigger, { color: c.ink }]}>{describeTrigger(event)}</Text>
          <Text style={[styles.hint, { color: c.inkMuted }]}>
            {new Date(event.createdAt).toLocaleString()}
          </Text>
          <Text style={[styles.hint, { color: c.inkMuted }]}>
            Lasted {formatDuration(event, now)}
            {event.resolvedAt
              ? ` · ended ${new Date(event.resolvedAt).toLocaleTimeString()}`
              : ' · still running'}
          </Text>
        </View>

        {!event.synced ? (
          <Banner
            tone="warning"
            message="This event has not uploaded yet. It is stored on this device and will sync when you are online."
          />
        ) : null}

        <Card title="Location">
          {lastLocation ? (
            <>
              <Row label="Last position" value={formatCoordinate(lastLocation)} />
              {lastLocation.accuracy !== null ? (
                <Row label="Accuracy" value={`±${Math.round(lastLocation.accuracy)} m`} />
              ) : null}
              <Button
                label="Open in Maps"
                variant="secondary"
                onPress={() => void Linking.openURL(pointMapsUrl(lastLocation))}
              />
            </>
          ) : (
            <Text style={[styles.hint, { color: c.caution }]}>
              No location was captured
              {event.locationFailure
                ? ` — ${event.locationFailure.toLowerCase().replace(/_/g, ' ')}`
                : ''}
              .
            </Text>
          )}
        </Card>

        {track.points > 0 ? (
          <Card title={`Tracked positions (${track.points})`}>
            <Row
              label="First fix"
              value={track.firstAt ? new Date(track.firstAt).toLocaleTimeString() : '—'}
            />
            <Row
              label="Last fix"
              value={track.lastAt ? new Date(track.lastAt).toLocaleTimeString() : '—'}
            />
            {track.displacementM !== null ? (
              <Row
                label="Moved (straight line)"
                value={
                  track.displacementM >= 1000
                    ? `${(track.displacementM / 1000).toFixed(2)} km`
                    : `${Math.round(track.displacementM)} m`
                }
              />
            ) : null}
            {track.bestAccuracyM !== null ? (
              <Row label="Best accuracy" value={`±${Math.round(track.bestAccuracyM)} m`} />
            ) : null}

            {route ? (
              <Button label="Open full route in Maps" onPress={() => void Linking.openURL(route)} />
            ) : null}

            <View style={styles.track}>
              {event.locationTrack
                .slice()
                .reverse()
                .map((point, index) => (
                  <Pressable
                    key={`${point.capturedAt}-${index}`}
                    onPress={() => void Linking.openURL(pointMapsUrl(point))}
                    accessibilityRole="button"
                    accessibilityLabel={`Open position ${track.points - index} in maps`}
                    style={({ pressed }) => [
                      styles.trackRow,
                      { borderColor: c.line, opacity: pressed ? 0.6 : 1 },
                    ]}
                  >
                    <Text style={[styles.trackIndex, { color: c.inkMuted }]}>
                      {track.points - index}
                    </Text>
                    <View style={styles.trackBody}>
                      <Text style={[styles.trackCoord, { color: c.ink }]}>
                        {formatCoordinate(point)}
                      </Text>
                      <Text style={[styles.hint, { color: c.inkMuted }]}>
                        {new Date(point.capturedAt).toLocaleTimeString()}
                        {point.accuracy !== null ? ` · ±${Math.round(point.accuracy)} m` : ''}
                      </Text>
                    </View>
                    <Ionicons name="open-outline" size={16} color={c.accent} />
                  </Pressable>
                ))}
            </View>
          </Card>
        ) : null}

        <Card title="Contacts alerted">
          {notified.length === 0 ? (
            <Text style={[styles.hint, { color: c.caution }]}>
              Nobody was alerted for this emergency.
            </Text>
          ) : (
            notified.map((name, index) => (
              <Row key={index} label={`Contact ${index + 1}`} value={name} />
            ))
          )}
        </Card>

        {event.predictedAction || event.detectedKeyword || event.scores.threat !== null ? (
          <Card title="What SafeHer detected">
            {event.predictedAction ? (
              <Row
                label="Movement"
                value={`${event.predictedAction.replace(/_/g, ' ').toLowerCase()}${
                  event.predictedConfidence !== null
                    ? ` (${Math.round(event.predictedConfidence * 100)}%)`
                    : ''
                }`}
              />
            ) : null}
            {event.detectedKeyword ? (
              <Row
                label="Keyword"
                value={`"${event.detectedKeyword}"${event.detectedLanguage ? ` · ${event.detectedLanguage}` : ''}`}
              />
            ) : null}
            {event.scores.motion !== null ? (
              <Row label="Motion score" value={event.scores.motion.toFixed(3)} />
            ) : null}
            {event.scores.voice !== null ? (
              <Row label="Voice score" value={event.scores.voice.toFixed(3)} />
            ) : null}
            {event.scores.threat !== null ? (
              <Row label="Threat score" value={event.scores.threat.toFixed(3)} />
            ) : null}
            {event.modelVersion ? <Row label="Model" value={event.modelVersion} /> : null}
            {event.triggerReasons.length > 0 ? (
              <Text style={[styles.hint, { color: c.inkMuted }]}>
                {event.triggerReasons.join(' · ')}
              </Text>
            ) : null}
          </Card>
        ) : null}

        <Card
          title={
            event.evidencePaths.length > 0
              ? `Audio recordings (${event.evidencePaths.length})`
              : 'Audio recordings'
          }
        >
          {event.evidencePaths.length === 0 ? (
            <Text style={[styles.hint, { color: c.inkMuted }]}>
              {event.status === 'ACTIVE' || event.status === 'NOTIFIED'
                ? 'Recording is still in progress. It is saved when the emergency ends.'
                : 'No audio was recorded for this emergency.'}
            </Text>
          ) : (
            <>
              <View style={styles.players}>
                {event.evidencePaths.map((path, index) => (
                  <EvidencePlayer key={path} path={path} index={index + 1} />
                ))}
              </View>
              <Text style={[styles.hint, { color: c.inkMuted }]}>
                Recorded from the moment this emergency was confirmed. Kept on this
                device and never shared with your contacts.
              </Text>
            </>
          )}
        </Card>

        <Card title="Record">
          <Row label="Event ID" value={event.id} />
          <Row label="Uploaded" value={event.synced ? 'Yes' : 'Not yet'} />
        </Card>
      </View>
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: c.ink }]} selectable>
        {value}
      </Text>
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
  gap: { gap: spacing.lg },
  summary: { borderLeftWidth: 3, borderRadius: radius.md, gap: spacing.xs, padding: spacing.lg },
  status: {
    fontSize: typography.label.fontSize,
    fontWeight: '700',
    letterSpacing: typography.label.letterSpacing,
  },
  trigger: { fontSize: typography.title.fontSize, fontWeight: '700' },
  row: { flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between' },
  rowLabel: { fontSize: typography.caption.fontSize },
  rowValue: {
    flexShrink: 1,
    fontSize: typography.caption.fontSize,
    fontWeight: '600',
    textAlign: 'right',
  },
  hint: { fontSize: typography.caption.fontSize, lineHeight: 19 },
  players: { gap: spacing.sm },
  track: { gap: spacing.xs, paddingTop: spacing.sm },
  trackRow: {
    alignItems: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.sm,
  },
  trackIndex: { fontSize: 11, fontVariant: ['tabular-nums'], fontWeight: '700', width: 24 },
  trackBody: { flex: 1, gap: 1 },
  trackCoord: { fontSize: typography.caption.fontSize, fontVariant: ['tabular-nums'], fontWeight: '600' },
});
