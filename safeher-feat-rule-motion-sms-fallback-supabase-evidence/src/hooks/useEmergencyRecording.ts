import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { useCallback, useEffect, useRef } from 'react';

import { persistEvidenceLocally } from '@/features/evidence/evidenceService';
import {
  MAX_RECORDING_MS,
  RECORDING_OPTIONS,
} from '@/features/evidence/recordingConfig';
import { voiceModel } from '@/features/voice/voiceModel';
import { useEmergencyStore } from '@/store/emergencyStore';
import { useRecordingStore } from '@/store/recordingStore';
import { useSettingsStore } from '@/store/settingsStore';
import { logger } from '@/utils/logger';

const SCOPE = 'emergencyRecording';
const TICK_MS = 1000;

/**
 * How long to wait between asking the speech recogniser to stop and trying to
 * open the microphone, and how long to wait before each further attempt.
 *
 * `ExpoSpeechRecognitionModule.abort()` returns immediately, but Android's
 * `SpeechRecognizer` releases its `AudioRecord` on its own schedule — a few
 * hundred milliseconds later. Preparing the recorder inside that window fails
 * with `start failed: -38`, which is what silently cost us the recording on
 * every voice-triggered emergency: the recogniser was listening at the exact
 * moment the emergency was confirmed, so the microphone was always busy.
 */
const START_ATTEMPT_DELAYS_MS = [350, 500, 1200];

/** One recording in progress. Null whenever the microphone is not ours. */
interface Session {
  eventId: string;
  /** False until `record()` has actually been accepted. */
  recording: boolean;
}

/** Whether this emergency is still the one that should be being recorded. */
function stillArmedFor(eventId: string): boolean {
  const state = useEmergencyStore.getState();
  const event = state.activeEvent;
  return (
    state.recordingArmed &&
    event !== null &&
    event.id === eventId &&
    event.status !== 'RESOLVED' &&
    event.status !== 'CANCELLED'
  );
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Puts the audio session into recording mode, keeping the microphone once
 * SafeHer is no longer the foreground app.
 *
 * Background recording needs the microphone foreground service installed by the
 * `expo-audio` config plugin (see app.config.ts). A build made before that
 * plugin was added rejects the request, and recording only while the app is in
 * front is still far better than not recording at all — so that case falls back
 * rather than losing the emergency's audio entirely.
 */
async function openAudioSession(): Promise<void> {
  const base = {
    allowsRecording: true,
    playsInSilentMode: true,
    // Exclusive audio focus: nothing else should be able to take the microphone
    // back in the middle of an emergency.
    interruptionMode: 'doNotMix',
  } as const;

  try {
    await setAudioModeAsync({ ...base, allowsBackgroundRecording: true });
  } catch (error) {
    logger.warn(
      SCOPE,
      'Background recording is unavailable in this build; recording will stop if SafeHer is backgrounded',
      error
    );
    await setAudioModeAsync(base);
  }
}

/**
 * Records audio for the whole duration of a confirmed emergency.
 *
 * Mounted at the **root**, not on the emergency screen. A recorder tied to a
 * screen stops the moment the user navigates away — and during an emergency
 * people do exactly that, to check contacts or the map. The recording has to
 * outlive any single screen.
 *
 * Starts only once an emergency is confirmed — the SOS button, a verification
 * countdown that expired, or a distress phrase repeated during that countdown.
 * The gate is the store's `recordingArmed` flag, which only those paths set, so
 * there is no code path that records during monitoring, during the countdown,
 * or merely because an event is held in memory. That is what makes "SafeHer
 * never records until an emergency is confirmed" a structural claim rather than
 * a promise: holding an event is not enough to open the microphone.
 *
 * Continuing to record once SafeHer is no longer the foreground app needs the
 * microphone foreground service that the `expo-audio` config plugin installs —
 * see app.config.ts. Without it Android 14+ cuts the microphone as soon as the
 * messaging app opens or the screen locks, which in an emergency is at once.
 */
export function useEmergencyRecording(): void {
  const recorder = useAudioRecorder(RECORDING_OPTIONS);

  const activeEvent = useEmergencyStore((s) => s.activeEvent);
  const armed = useEmergencyStore((s) => s.recordingArmed);
  const captureEnabled = useSettingsStore((s) => s.settings.captureAudioEvidence);

  const begin = useRecordingStore((s) => s.begin);
  const setState = useRecordingStore((s) => s.setState);
  const tick = useRecordingStore((s) => s.tick);
  const reset = useRecordingStore((s) => s.reset);

  // The recording in progress. Guards against a second start for the same
  // emergency when this hook re-runs, and against stopping a recorder that was
  // never started.
  const session = useRef<Session | null>(null);

  const isOpen =
    armed &&
    activeEvent !== null &&
    activeEvent.status !== 'RESOLVED' &&
    activeEvent.status !== 'CANCELLED';

  /**
   * Ends the recording and saves it to the event.
   *
   * The single exit: both marking yourself safe and hitting the length cap come
   * through here, so there is no route on which a recording is stopped without
   * also being written to the event. The cap used to have its own path that
   * stopped the recorder and reported "Saved to this device" while saving
   * nothing at all.
   */
  const finish = useCallback(async () => {
    const current = session.current;
    if (!current) return;
    // Claimed before the first await, so the length cap and the user marking
    // themselves safe in the same moment cannot both run this.
    session.current = null;

    const releaseMicrophone = () =>
      setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(
        () => {}
      );

    if (!current.recording) {
      // Nothing was ever captured: the emergency ended while the recorder was
      // still being prepared, or preparing failed and has already said so.
      if (useRecordingStore.getState().state === 'starting') {
        setState('failed', 'The emergency ended before recording could start.');
      }
      void releaseMicrophone();
      return;
    }

    setState('saving');
    try {
      await recorder.stop();
      const uri = recorder.uri;
      const event = useEmergencyStore.getState().activeEvent;

      if (uri && event && event.id === current.eventId) {
        const updated = await persistEvidenceLocally(event, uri);
        // Publishing this is what puts the clip in front of the user. Writing
        // it to SQLite alone left the completed screen rendering an event that
        // predated the recording, so it showed no player for a file that was
        // sitting on disk the whole time.
        useEmergencyStore.getState().attachEvidence(updated);
        setState('saved');
        // Back the clip up to Supabase in the background. The local copy is
        // already safe, so this never delays or blocks anything.
        void useEmergencyStore.getState().backUpEvidence(updated.id);
        logger.info(SCOPE, `Session recording saved for ${current.eventId}`);
      } else {
        setState('failed', 'The recording could not be attached to the emergency.');
      }
    } catch (error) {
      logger.warn(SCOPE, 'Could not save the session recording', error);
      setState('failed', 'The recording could not be saved.');
    }

    // Voice detection had the microphone taken from it; give it back.
    void releaseMicrophone();
  }, [recorder, setState]);

  useEffect(() => {
    if (!captureEnabled) return;

    // --- stop -------------------------------------------------------------
    if (!isOpen && session.current) {
      void finish();
      return;
    }

    // --- start ------------------------------------------------------------
    if (!isOpen || !activeEvent) return;

    if (session.current) {
      // Already recording this emergency. A session left over from a *different*
      // one would otherwise block recording for good, so it is closed out and
      // the next run of this effect starts the new one.
      if (session.current.eventId === activeEvent.id) return;
      void finish();
      return;
    }

    const eventId = activeEvent.id;
    const current: Session = { eventId, recording: false };
    session.current = current;

    void (async () => {
      begin(eventId);

      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setState('denied', 'Microphone access is needed to record during an emergency.');
        if (session.current === current) session.current = null;
        return;
      }

      // Only one thing can hold the microphone. The speech recogniser has
      // already done its job by this point — the emergency is confirmed — so it
      // releases the mic rather than both failing to use it.
      await voiceModel.stop();

      for (const backoff of START_ATTEMPT_DELAYS_MS) {
        await delay(backoff);

        // The emergency may have been resolved while we were waiting. Opening
        // the microphone now would record past the end of the emergency and
        // never be saved, because `finish` has already run.
        if (session.current !== current || !stillArmedFor(eventId)) {
          if (session.current === current) session.current = null;
          setState('idle');
          return;
        }

        try {
          await openAudioSession();
          await recorder.prepareToRecordAsync();
          recorder.record();

          current.recording = true;
          setState('recording');
          logger.info(SCOPE, `Recording started for ${eventId}`);
          return;
        } catch (error) {
          // Almost always the recogniser not having let go of the microphone
          // yet, so the next attempt usually succeeds.
          logger.warn(SCOPE, `Could not start recording (waited ${backoff}ms)`, error);
        }
      }

      logger.error(SCOPE, `Recording could not be started for ${eventId}`);
      setState('failed', 'Recording could not be started — the microphone was busy.');
      if (session.current === current) session.current = null;
      // An attempt may have got as far as claiming the audio session before
      // failing; leaving it claimed would keep the microphone from everything
      // else for the rest of the emergency.
      void setAudioModeAsync({
        allowsRecording: false,
        allowsBackgroundRecording: false,
      }).catch(() => {});
    })();
  }, [isOpen, activeEvent, captureEnabled, recorder, finish, begin, setState]);

  // Elapsed time, and the hard stop.
  useEffect(() => {
    if (!isOpen) return;

    const timer = setInterval(() => {
      const current = session.current;
      if (!current?.recording) return;

      const elapsed = recorder.currentTime;
      tick(elapsed);

      // An emergency that is never resolved would otherwise record until the
      // phone runs out of storage — and a phone with no space cannot write the
      // emergency record itself, which matters far more than the audio.
      if (elapsed * 1000 >= MAX_RECORDING_MS) {
        logger.warn(SCOPE, 'Recording hit the maximum length and was stopped');
        void finish();
      }
    }, TICK_MS);

    return () => clearInterval(timer);
  }, [isOpen, recorder, tick, finish]);

  // Clear the panel once the emergency is fully closed out.
  useEffect(() => {
    if (activeEvent === null) reset();
  }, [activeEvent, reset]);
}
