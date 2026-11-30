import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EvidencePlayer } from '@/components/EvidencePlayer';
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
import type { EmergencyEvent } from '@/types/emergency';
import { radius, spacing, typography } from '@/theme/tokens';

export type EventAudience = 'self' | 'caretaker';

interface EventDetailViewProps {
  event: EmergencyEvent;
  now: number;
  /** Who is looking: the person it happened to, or one of her caretakers. */
  audience: EventAudience;
  /** Heading shown above the record. */
  title: string;
  onClose: () => void;
  /**
   * Names of the contacts alerted. Null for a caretaker, who cannot read her
   * contact list and is shown how many were reached instead.
   */
  notifiedNames: string[] | null;
}

/**
 * Everything recorded about one emergency.
 *
 * Includes the model's own output — predicted action, confidence, model
 * version. That detail is deliberately absent from the SMS contacts receive,
 * but the person it happened to, and the caretakers she linked, are entitled to
 * see exactly why her phone raised an alarm.
 */
export function EventDetailView({
  event,
  now,
  audience,
  title,
  onClose,
  notifiedNames,
}: EventDetailViewProps) {
  const c = useTheme();
  const resolved = event.status === 'RESOLVED' || event.status === 'CANCELLED';
  const accent = resolved ? c.safe : c.critical;
  const track = summariseTrack(event.locationTrack, distanceBetween);
  const route = routeMapsUrl(event.locationTrack);
  const lastLocation = event.location;

  const open = event.status === 'ACTIVE' || event.status === 'NOTIFIED';

  return (
    <>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]} numberOfLines={1}>
          {title}
        </Text>
        <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}>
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

        {audience === 'caretaker' && open ? (
          <Banner
            tone="error"
            message="This emergency is still running. Her position below updates about every 10 seconds while her phone has signal."
          />
        ) : null}

        {audience === 'self' && !event.synced ? (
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
                label={audience === 'caretaker' && open ? 'Open her live position in Maps' : 'Open in Maps'}
                variant={audience === 'caretaker' && open ? 'primary' : 'secondary'}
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
          {event.notifiedContactIds.length === 0 ? (
            <Text style={[styles.hint, { color: c.caution }]}>
              No contact was messaged for this emergency.
            </Text>
          ) : notifiedNames ? (
            notifiedNames.map((name, index) => (
              <Row key={index} label={`Contact ${index + 1}`} value={name} />
            ))
          ) : (
            <Row
              label="Messaged by SMS"
              value={`${event.notifiedContactIds.length} contact(s)`}
            />
          )}
        </Card>

        {event.triggerType === 'MANUAL_SOS' ? (
          <Card title="Why the emergency was raised">
            <Text style={[styles.hint, { color: c.ink }]}>
              The SOS button was pressed by hand. No detection was involved.
            </Text>
          </Card>
        ) : null}

        {event.predictedAction || event.detectedKeyword || event.scores.threat !== null ? (
          <Card title="Why the emergency was raised">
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
                ? audience === 'caretaker'
                  ? 'Recording is in progress on her phone. It is uploaded when the emergency ends.'
                  : 'Recording is still in progress. It is saved when the emergency ends.'
                : 'No audio was recorded for this emergency.'}
            </Text>
          ) : (
            <>
              <View style={styles.players}>
                {event.evidencePaths.map((path, index) => (
                  <EvidencePlayer
                    key={path}
                    path={path}
                    index={index + 1}
                    remoteLabel={audience === 'caretaker' ? 'Stored in her account' : undefined}
                  />
                ))}
              </View>
              <Text style={[styles.hint, { color: c.inkMuted }]}>
                {audience === 'caretaker'
                  ? 'Recorded on her phone from the moment this emergency was confirmed. A clip appears here once her phone has uploaded it.'
                  : 'Recorded from the moment this emergency was confirmed. Backed up to your private cloud storage so it can be played on any phone you sign in on. Never sent to your SMS contacts; caretakers you link can play it.'}
              </Text>
            </>
          )}
        </Card>

        <Card title="Record">
          <Row label="Event ID" value={event.id} />
          {audience === 'self' ? (
            <Row label="Uploaded" value={event.synced ? 'Yes' : 'Not yet'} />
          ) : null}
        </Card>
      </View>
    </>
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
