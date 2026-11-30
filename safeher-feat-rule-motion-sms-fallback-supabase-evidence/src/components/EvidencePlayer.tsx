import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isRemotePath } from '@/features/evidence/evidencePaths';
import { getEvidenceUrl } from '@/features/evidence/evidenceService';
import { formatRecordingLength } from '@/features/evidence/recordingConfig';
import { useTheme } from '@/hooks/useTheme';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Plays one evidence recording.
 *
 * One component per clip rather than one player handling a list, because
 * `useAudioPlayer` is a hook and cannot be called in a loop — and because two
 * clips playing at once would be useless anyway.
 *
 * Handles both storage locations: a local `file://` path plays directly, while a
 * clip uploaded to Cloud Storage needs a signed URL resolved first.
 */
/**
 * Whether a device-local clip is actually on this phone.
 *
 * A restored event keeps the paths of recordings made by an earlier install,
 * but the files were deleted along with that install. Handing such a path to
 * the player left it on "loading…" forever with no explanation.
 */
function localClipExists(path: string): boolean {
  try {
    return new File(path).exists;
  } catch {
    return false;
  }
}

const NOT_ON_THIS_PHONE =
  'Recorded on a previous install of SafeHer. The audio stayed on that phone and cannot be played here.';

export function EvidencePlayer({
  path,
  index,
  remoteLabel = 'Stored in your account',
}: {
  path: string;
  index: number;
  /** Where a cloud clip is said to live. A caretaker is playing *her* clip. */
  remoteLabel?: string;
}) {
  const c = useTheme();
  // Checked once: a clip does not appear on disk while this screen is open.
  const [missing] = useState(() => !isRemotePath(path) && !localClipExists(path));
  const [source, setSource] = useState<string | null>(
    isRemotePath(path) || missing ? null : path
  );
  const [error, setError] = useState<string | null>(missing ? NOT_ON_THIS_PHONE : null);

  const player = useAudioPlayer(source ?? undefined);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    if (!isRemotePath(path)) return;
    void getEvidenceUrl(path).then((url) => {
      if (url) setSource(url);
      else setError('This recording could not be opened.');
    });
  }, [path]);

  // No manual cleanup here. `useAudioPlayer` releases the player itself when
  // this unmounts, which also stops playback. A `player.remove()` in an effect
  // cleanup ran *after* that release — hooks clean up in declaration order — and
  // using a released native object throws, which crashed the app whenever a
  // screen showing a recording was closed.

  function toggle() {
    if (status.playing) {
      player.pause();
      return;
    }
    // Restarts from the beginning once it has run to the end, rather than
    // appearing to do nothing.
    if (status.didJustFinish || status.currentTime >= status.duration) {
      void player.seekTo(0);
    }
    player.play();
  }

  const duration = Number.isFinite(status.duration) ? status.duration : 0;
  const progress = duration > 0 ? Math.min(1, status.currentTime / duration) : 0;

  return (
    <View style={[styles.wrap, { backgroundColor: c.surfaceAlt, borderColor: c.line }]}>
      <Pressable
        onPress={toggle}
        disabled={!status.isLoaded || error !== null}
        accessibilityRole="button"
        accessibilityLabel={
          status.playing ? `Pause recording ${index}` : `Play recording ${index}`
        }
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: error ? c.surfaceAlt : c.accent,
            opacity: !status.isLoaded || error ? 0.4 : pressed ? 0.8 : 1,
          },
        ]}
      >
        <Ionicons
          name={status.playing ? 'pause' : 'play'}
          size={20}
          color={error ? c.inkMuted : c.accentInk}
        />
      </Pressable>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: c.ink }]}>Recording {index}</Text>
          <Text style={[styles.time, { color: c.inkMuted }]}>
            {status.isLoaded
              ? `${formatRecordingLength(status.currentTime)} / ${formatRecordingLength(duration)}`
              : error
                ? '—'
                : 'loading…'}
          </Text>
        </View>

        <View style={[styles.track, { backgroundColor: c.line }]}>
          <View
            style={[styles.fill, { backgroundColor: c.accent, width: `${progress * 100}%` }]}
          />
        </View>

        <Text style={[styles.meta, { color: error ? c.caution : c.inkMuted }]}>
          {error ?? (isRemotePath(path) ? remoteLabel : 'Stored on this device')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
  },
  button: {
    alignItems: 'center',
    borderRadius: radius.pill,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  body: { flex: 1, gap: spacing.xs },
  titleRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  title: { fontSize: typography.caption.fontSize, fontWeight: '600' },
  time: { fontSize: 11, fontVariant: ['tabular-nums'] },
  track: { borderRadius: radius.pill, height: 4, overflow: 'hidden' },
  fill: { height: '100%' },
  meta: { fontSize: 10 },
});
