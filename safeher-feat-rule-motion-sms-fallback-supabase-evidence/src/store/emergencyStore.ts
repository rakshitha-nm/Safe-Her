import { create } from 'zustand';

import { getEvent, listEvents, saveEvent } from '@/database/sqlite';
import { isRemotePath, replaceEvidencePath } from '@/features/evidence/evidencePaths';
import { uploadEvidence } from '@/features/evidence/evidenceService';
import {
  clearMachineState,
  loadMachineState,
  saveMachineState,
} from '@/features/emergency/persistedState';
import {
  attachLocation,
  closeAbandonedEvents,
  closeEvent,
  createEmergencyEvent,
  flushOutbox,
  recordNotifiedContacts,
  restoreRemoteEvents,
  syncEvent,
} from '@/features/emergency/emergencyService';
import {
  INITIAL_STATE,
  isEmergencyOpen,
  reduce,
  type MachineAction,
  type MachineState,
} from '@/features/emergency/machine';
import { alertableContacts } from '@/features/contacts/contactsService';
import {
  composeAlertMessage,
  composeLocationUpdate,
} from '@/features/notifications/alertMessage';
import {
  captureTrackPoint,
  TRACK_INTERVAL_MS,
} from '@/features/emergency/locationTracker';
import { sendDirectSms } from '@/features/notifications/directSms';
import { describeSmsFailure } from '@/features/notifications/smsErrors';
import { sendSmsAlert } from '@/features/notifications/smsDispatch';
import {
  dismissNotification,
  notifyEmergencyActive,
} from '@/features/notifications/localNotifications';
import { useContactsStore } from '@/store/contactsStore';
import { useGuardiansStore } from '@/store/guardiansStore';
import {
  buildCaretakerMessages,
  sendExpoPush,
  type CaretakerPushKind,
} from '@/features/caretakers/caretakerPush';
import { monitoringService } from '@/features/threat/monitoringService';
import { useSettingsStore } from '@/store/settingsStore';
import { useAuthStore } from '@/store/authStore';
import type { EmergencyEvent, ThreatScores, TriggerType } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'emergencyStore';

/** Users whose history has been restored from Firestore during this launch. */
const restoredUsers = new Set<string>();

interface TriggerInput {
  userId: string;
  triggerType: TriggerType;
  triggerReasons?: string[];
  scores?: ThreatScores;
  detectedKeyword?: string | null;
  detectedLanguage?: string | null;
  predictedAction?: string | null;
  predictedConfidence?: number | null;
  modelVersion?: string | null;
}

export type AlertStatus =
  | 'idle'
  | 'awaitingLocation'
  | 'scheduled'
  | 'sending'
  | 'sent'
  | 'partial'
  | 'cancelled'
  | 'unsupported'
  | 'denied'
  | 'failed'
  | 'noContacts';

export interface AlertState {
  status: AlertStatus;
  /** Epoch ms at which queued messages go out. Null unless scheduled. */
  sendsAt: number | null;
  detail: string | null;
}

interface EmergencyState {
  machine: MachineState;
  activeEvent: EmergencyEvent | null;
  /**
   * Whether evidence capture should be running.
   *
   * Set only where an emergency is *confirmed* — the SOS button, a countdown
   * that expired, a distress phrase repeated during verification — and by
   * recovery of an emergency still genuinely in progress. Having the recorder
   * key off this rather than off `activeEvent` alone is what keeps "SafeHer
   * never records until an emergency is confirmed" true: merely holding an
   * event in memory, as recovery does before it has decided anything, is not
   * enough to open the microphone.
   */
  recordingArmed: boolean;
  alert: AlertState;
  history: EmergencyEvent[];
  historyLoading: boolean;
  error: string | null;
  notificationId: string | null;

  dispatch: (action: MachineAction) => void;
  setVerificationSeconds: (seconds: number) => void;
  /** Stops queued messages going out. */
  cancelPendingAlert: () => void;
  /** Sends queued messages immediately instead of waiting out the delay. */
  sendAlertNow: () => Promise<void>;

  /** Opens an emergency. Returns the event, or null if one was already open. */
  trigger: (input: TriggerInput) => Promise<EmergencyEvent | null>;
  markContactsNotified: (contactIds: string[]) => Promise<void>;
  /**
   * Publishes an event that has just had a recording attached to it.
   *
   * The recorder writes the clip and the updated event to SQLite itself, but
   * nothing in the app reads events back from SQLite until the History tab is
   * next opened. Without this the completed screen — the one place the user
   * looks immediately after marking themselves safe — rendered `evidencePaths`
   * from a copy of the event made before the recording existed, and so never
   * showed a player even when the file was on disk.
   */
  attachEvidence: (updated: EmergencyEvent) => void;
  /**
   * Uploads an event's on-device clips to Supabase and records their cloud
   * paths. Safe to call repeatedly: already-uploaded clips are skipped, and a
   * failed upload is simply tried again next time.
   */
  backUpEvidence: (eventId: string) => Promise<void>;
  resolveActive: () => Promise<void>;
  loadHistory: (userId: string) => Promise<void>;
  /** Re-opens an emergency left running when the app was killed. */
  recover: (userId: string) => Promise<void>;
  reset: () => void;
}

/**
 * Events whose caretakers have been pushed an emergency alert. Guards against a
 * second alert when "send now" follows the timer, and decides whether an
 * "is safe" follow-up is owed when the emergency ends.
 */
const caretakersAlerted = new Set<string>();

/**
 * Pushes to every linked caretaker. Fire-and-forget: a caretaker without the
 * app, a dead network or Expo being down must never hold up the SMS path.
 */
function pushCaretakers(event: EmergencyEvent, kind: CaretakerPushKind): void {
  if (kind === 'emergency') {
    if (caretakersAlerted.has(event.id)) return;
    caretakersAlerted.add(event.id);
  } else if (!caretakersAlerted.delete(event.id)) {
    return;
  }

  const { profile, user } = useAuthStore.getState();
  const name = profile?.name || user?.displayName || 'A SafeHer user';
  const messages = buildCaretakerMessages(
    useGuardiansStore.getState().guardians.map((g) => g.pushToken),
    kind,
    event,
    name
  );
  if (messages.length === 0) return;

  void sendExpoPush(messages)
    .then((accepted) => logger.info(SCOPE, `Caretaker ${kind} push accepted for ${accepted} device(s)`))
    .catch((error) => logger.warn(SCOPE, 'Caretaker push failed', error));
}

/** Events whose clips are uploading now, so two callers never race. */
const backupsInFlight = new Set<string>();

function findEvent(
  state: { activeEvent: EmergencyEvent | null; history: EmergencyEvent[] },
  id: string
): EmergencyEvent | null {
  if (state.activeEvent?.id === id) return state.activeEvent;
  return state.history.find((e) => e.id === id) ?? null;
}

export const useEmergencyStore = create<EmergencyState>((set, get) => ({
  machine: INITIAL_STATE,
  activeEvent: null,
  recordingArmed: false,
  alert: { status: 'idle', sendsAt: null, detail: null },
  history: [],
  historyLoading: false,
  error: null,
  notificationId: null,

  dispatch: (action) =>
    set((s) => {
      const machine = reduce(s.machine, action);
      // Persisted on every transition so a VERIFYING countdown survives the
      // process being killed — it exists nowhere else.
      void saveMachineState(machine);
      return { machine };
    }),

  cancelPendingAlert: () => {
    clearAlertTimer();
    set({ alert: { status: 'cancelled', sendsAt: null, detail: 'No messages were sent.' } });
  },

  sendAlertNow: async () => {
    clearAlertTimer();
    const event = get().activeEvent;
    if (event) await deliverAlert(event, set, get);
  },

  setVerificationSeconds: (seconds) =>
    set((s) => ({ machine: { ...s.machine, verificationSeconds: seconds } })),

  trigger: async (input) => {
    const { triggerType } = input;
    // The machine is the single source of truth on duplicates.
    if (isEmergencyOpen(get().machine)) {
      logger.info(SCOPE, 'Trigger ignored: an emergency is already open');
      return null;
    }

    set({ error: null });
    let event: EmergencyEvent;
    try {
      event = await createEmergencyEvent(input);
    } catch (error) {
      logger.error(SCOPE, 'Could not commit the emergency locally', error);
      set({ error: 'Could not start the emergency. Try again, or call for help directly.' });
      return null;
    }

    set((s) => ({
      activeEvent: event,
      // Confirmed: this is the point recording is allowed to start, and the
      // only one reached by the SOS button and by an expired countdown alike.
      recordingArmed: true,
      machine:
        triggerType === 'MANUAL_SOS'
          ? reduce(s.machine, { type: 'MANUAL_SOS', eventId: event.id })
          : reduce(s.machine, { type: 'VERIFY_EXPIRED', eventId: event.id }),
    }));

    // Everything below is best-effort. Each step is independent so that one
    // failing service cannot stop the others.
    void enrich(event, set, get);
    return event;
  },

  markContactsNotified: async (contactIds) => {
    const current = get().activeEvent;
    if (!current) return;
    try {
      const updated = await recordNotifiedContacts(current, contactIds);
      set((s) => ({
        activeEvent: updated,
        machine: reduce(s.machine, { type: 'CONTACTS_NOTIFIED' }),
      }));
      void syncEvent(updated);
    } catch (error) {
      logger.error(SCOPE, 'Could not record notified contacts', error);
    }
  },

  attachEvidence: (updated) => {
    set((s) => ({
      // Only replace the active event if it is still the same emergency; a
      // recording saved late must never resurrect an event that has moved on.
      activeEvent: s.activeEvent?.id === updated.id ? updated : s.activeEvent,
      history: s.history.some((e) => e.id === updated.id)
        ? s.history.map((e) => (e.id === updated.id ? updated : e))
        : s.history,
    }));
    // The path belongs on the remote record too, so evidence is discoverable
    // from another device even though the audio itself stays on this one.
    void syncEvent(updated);
  },

  backUpEvidence: async (eventId) => {
    if (backupsInFlight.has(eventId)) return;
    backupsInFlight.add(eventId);
    try {
      const snapshot = findEvent(get(), eventId) ?? (await getEvent(eventId));
      if (!snapshot) return;

      for (const local of snapshot.evidencePaths.filter((p) => !isRemotePath(p))) {
        const outcome = await uploadEvidence(snapshot, local);
        if (!outcome.uploaded) continue;

        // Re-read: the emergency may have been resolved or had another clip
        // attached while this one was uploading. Writing back the snapshot
        // would silently undo those changes.
        const latest = findEvent(get(), eventId) ?? (await getEvent(eventId));
        if (!latest) return;
        const updated: EmergencyEvent = {
          ...latest,
          evidencePaths: replaceEvidencePath(latest.evidencePaths, local, outcome.remotePath),
          synced: false,
        };
        await saveEvent(updated);
        get().attachEvidence(updated);
      }
    } finally {
      backupsInFlight.delete(eventId);
    }
  },

  resolveActive: async () => {
    const { activeEvent, notificationId } = get();
    if (!activeEvent) return;
    // Marking yourself safe must stop messages that have not gone out yet, must
    // stop following the user's location, and must discard the evidence that
    // caused it — otherwise the same detection re-escalates seconds later.
    clearAlertTimer();
    clearTrackTimer();
    monitoringService.suppressAfterCancel();
    try {
      const updated = await closeEvent(activeEvent, 'RESOLVED');
      await dismissNotification(notificationId);
      set((s) => ({
        activeEvent: updated,
        // Disarming stops the recorder, which saves what it has to the event.
        recordingArmed: false,
        notificationId: null,
        machine: reduce(s.machine, { type: 'RESOLVED' }),
        history: [updated, ...s.history.filter((e) => e.id !== updated.id)],
      }));
      void syncEvent(updated);
      pushCaretakers(updated, 'safe');
    } catch (error) {
      logger.error(SCOPE, 'Could not resolve the emergency', error);
      set({ error: 'Could not mark you safe. Try again.' });
    }
  },

  loadHistory: async (userId) => {
    set({ historyLoading: true });

    // What is on the device is shown first. The network steps below can take a
    // long time offline — a Firestore write waits for the server — and they
    // used to hold the list back with them.
    try {
      set({ history: await listEvents(userId), historyLoading: false });
    } catch (error) {
      logger.error(SCOPE, 'Could not load history', error);
      set({ historyLoading: false, error: 'Could not load your emergency history.' });
      return;
    }

    // Push first, so anything changed on this phone reaches the account before
    // the account is compared against the phone.
    await flushOutbox(userId).catch((error) =>
      logger.warn(SCOPE, 'Could not flush the event outbox', error)
    );

    // Once per user per launch is enough to recover from a reinstall; doing it
    // on every visit to History would spend Firestore reads for nothing. It is
    // marked done only when the read succeeds, so an offline first attempt is
    // retried next time.
    if (restoredUsers.has(userId)) return;
    const restored = await restoreRemoteEvents(userId);
    if (restored === null) return;
    restoredUsers.add(userId);

    // The user may have signed out while this was running.
    if (restored > 0 && useAuthStore.getState().user?.uid === userId) {
      try {
        set({ history: await listEvents(userId) });
      } catch (error) {
        logger.error(SCOPE, 'Could not reload history after restoring', error);
      }
    }
  },

  recover: async (userId) => {
    try {
      // The persisted machine is the authority on an in-flight countdown; the
      // database is the authority on confirmed events. Both are consulted.
      const persisted = await loadMachineState();

      if (persisted && persisted.machine.phase === 'VERIFYING') {
        if (persisted.verificationExpired) {
          // The countdown ran out while the app was not running. Resuming it
          // would either fire a stale emergency or show a negative timer, so it
          // is surfaced rather than silently acted on.
          logger.info(SCOPE, 'Discarding a verification countdown that expired while closed');
          await clearMachineState();
          set({
            error:
              'A possible emergency was detected while SafeHer was closed, and the countdown expired before it could ask you. No alert was sent.',
          });
        } else {
          set({ machine: persisted.machine });
          logger.info(SCOPE, 'Restored an in-progress verification countdown');
          return;
        }
      }

      // Anything still open but too old to be happening is closed out here, so
      // it cannot be adopted on this launch or on any later one. Without the
      // sweep every launch reopened the newest abandoned event, reported an
      // emergency in progress, and started recording — and resolving it merely
      // exposed the one beneath.
      const live = await closeAbandonedEvents(userId);

      const open = live[0];
      if (open) {
        logger.info(SCOPE, `Recovered open emergency ${open.id}`);
        set((s) => ({
          activeEvent: open,
          // Still genuinely in progress, so evidence capture resumes with it.
          recordingArmed: true,
          machine: reduce(s.machine, {
            type: 'RECOVERED',
            eventId: open.id,
            triggerType: open.triggerType,
            notified: open.status === 'NOTIFIED',
          }),
        }));
        return;
      }

      // Nothing is open, so a persisted EMERGENCY describes an emergency that
      // has since been closed — or one whose database write never landed. Both
      // are cleared rather than left to be restored as a phantom next launch.
      if (persisted) await clearMachineState();
    } catch (error) {
      logger.warn(SCOPE, 'Could not restore emergency state', error);
    }
  },

  reset: () => {
    clearAlertTimer();
    clearTrackTimer();
    restoredUsers.clear();
    void clearMachineState();
    set({
      machine: INITIAL_STATE,
      activeEvent: null,
      recordingArmed: false,
      alert: { status: 'idle', sendsAt: null, detail: null },
      history: [],
      historyLoading: false,
      error: null,
      notificationId: null,
    });
  },
}));


/**
 * Automatic alerting.
 *
 * This lives in the store rather than in a screen so it runs on the emergency
 * path itself: an alert must go out whether or not the active-emergency screen
 * ever mounts — the app may be backgrounded when an automatic countdown expires.
 */

let alertTimer: ReturnType<typeof setTimeout> | null = null;
let trackTimer: ReturnType<typeof setInterval> | null = null;
let lastUpdateSentAt = 0;
let updateCount = 0;

function clearTrackTimer(): void {
  if (trackTimer) {
    clearInterval(trackTimer);
    trackTimer = null;
  }
}

/**
 * Follows the user while an emergency is running.
 *
 * Position is captured every 10 seconds — that costs nothing and builds the
 * track shown in the app and stored on the event. Sending a *message* is
 * separate and much less frequent, because each one costs money and buzzes the
 * contact's phone; a contact who receives six texts a minute stops reading them,
 * which defeats the purpose.
 *
 * An update is sent only when the interval has elapsed **and** the position has
 * actually changed, so a stationary person does not generate a stream of
 * identical messages.
 */
function startLocationTracking(set: Setter, get: Getter): void {
  clearTrackTimer();
  lastUpdateSentAt = Date.now();
  updateCount = 0;

  trackTimer = setInterval(async () => {
    const current = get().activeEvent;
    if (!current || current.status === 'RESOLVED' || current.status === 'CANCELLED') {
      clearTrackTimer();
      return;
    }

    const result = await captureTrackPoint(current);
    if (!result) return;

    if (get().activeEvent?.id === result.event.id) set({ activeEvent: result.event });

    const { locationUpdateSeconds, autoSendSms } = useSettingsStore.getState().settings;
    if (!autoSendSms || locationUpdateSeconds <= 0) return;

    // Sent on every interval, whether or not the person has moved: a contact
    // following an emergency in real time needs the steady confirmation that
    // tracking is still live, and silence is indistinguishable from the phone
    // having been taken. The message says "Same place." when nothing changed.
    if (Date.now() - lastUpdateSentAt < locationUpdateSeconds * 1000) return;

    const targets = alertableContacts(useContactsStore.getState().contacts).filter((c) =>
      result.event.notifiedContactIds.includes(c.id)
    );
    if (targets.length === 0) return;

    const { profile, user } = useAuthStore.getState();
    const name = profile?.name || user?.displayName || 'A SafeHer user';

    lastUpdateSentAt = Date.now();
    updateCount += 1;

    const outcome = await sendDirectSms(
      targets,
      composeLocationUpdate(result.event, name, updateCount, result.movedMetres)
    );
    if (outcome.status === 'sent') {
      set({
        alert: {
          status: 'sent',
          sendsAt: null,
          detail: `Location update ${updateCount} sent to ${outcome.result.sentContactIds.length} contact(s).`,
        },
      });
      logger.info(SCOPE, `Location update ${updateCount} sent`);
    }
  }, TRACK_INTERVAL_MS);
}

function clearAlertTimer(): void {
  if (alertTimer) {
    clearTimeout(alertTimer);
    alertTimer = null;
  }
}

/** Actually sends, and records who was reached. */
async function deliverAlert(
  event: EmergencyEvent,
  set: Setter,
  get: Getter
): Promise<void> {
  // Always compose from the newest version of the event. The one captured when
  // the timer was armed may predate the location arriving, and a message
  // without coordinates is the single least useful thing this app can send.
  const latest = get().activeEvent?.id === event.id ? get().activeEvent! : event;

  // Caretakers hear at the same moment as SMS contacts — after the undo
  // window, never before — and independently of whether any SMS succeeds.
  pushCaretakers(latest, 'emergency');

  const targets = alertableContacts(useContactsStore.getState().contacts);
  if (targets.length === 0) {
    set({
      alert: {
        status: 'noContacts',
        sendsAt: null,
        detail: 'Nobody is marked to be alerted, so no message was sent.',
      },
    });
    return;
  }

  const { profile, user } = useAuthStore.getState();
  const name = profile?.name || user?.displayName || 'A SafeHer user';

  set({ alert: { status: 'sending', sendsAt: null, detail: null } });

  const outcome = await sendDirectSms(targets, composeAlertMessage(latest, name));

  if (outcome.status === 'unsupported') {
    set({ alert: { status: 'unsupported', sendsAt: null, detail: outcome.reason } });
    return;
  }
  if (outcome.status === 'permission-denied') {
    set({
      alert: {
        status: 'denied',
        sendsAt: null,
        detail: 'SafeHer does not have permission to send SMS. Use the button below instead.',
      },
    });
    return;
  }

  const { sentContactIds, failed } = outcome.result;
  if (sentContactIds.length > 0) await get().markContactsNotified(sentContactIds);

  if (failed.length === 0) {
    set({
      alert: {
        status: 'sent',
        sendsAt: null,
        detail: `${sentContactIds.length} contact(s) messaged.`,
      },
    });
  } else {
    const failure = describeSmsFailure(failed[0].reason);

    if (sentContactIds.length === 0) {
      // Nothing got through. An emergency that reaches nobody is the worst
      // outcome this app can produce, so rather than reporting a failure and
      // stopping, hand the message straight to the phone's messaging app with
      // everything filled in — one tap from the user and it still goes out.
      logger.warn(SCOPE, `Automatic send failed entirely: ${failed[0].reason}`);
      set({
        alert: {
          status: 'failed',
          sendsAt: null,
          detail: `${failure.message} Opening your messaging app instead.`,
        },
      });

      if (failure.offerComposer) {
        const composer = await sendSmsAlert(targets, composeAlertMessage(latest, name));
        if (composer.status === 'sent') {
          await get().markContactsNotified(composer.contactIds);
          set({
            alert: {
              status: 'sent',
              sendsAt: null,
              detail: `Handed to your messaging app for ${composer.contactIds.length} contact(s).`,
            },
          });
        }
      }
    } else {
      set({
        alert: {
          status: 'partial',
          sendsAt: null,
          detail: `${sentContactIds.length} of ${sentContactIds.length + failed.length} messaged. ${failure.message}`,
        },
      });
    }
  }
  logger.info(
    SCOPE,
    `Alert delivered for ${latest.id}: ${sentContactIds.length} sent, ` +
      `location ${latest.location ? 'included' : 'unavailable'}`
  );

  // Only follow someone whose contacts actually know an emergency is happening.
  if (get().activeEvent?.notifiedContactIds.length) startLocationTracking(set, get);
}

/**
 * Queues the alert, honouring the configured delay.
 *
 * The delay is the only chance to undo an accidental manual SOS — an SMS cannot
 * be recalled — so it is a real timer, not a UI animation. A delay of 0 sends
 * straight away.
 */
function scheduleAlert(event: EmergencyEvent, set: Setter, get: Getter): void {
  const { autoSendSms, autoSendDelaySeconds } = useSettingsStore.getState().settings;

  if (!autoSendSms) {
    set({ alert: { status: 'idle', sendsAt: null, detail: null } });
    // Automatic SMS is off, but caretakers asked to be told; a push costs her
    // nothing and is followed by "is safe" if she cancels.
    pushCaretakers(event, 'emergency');
    return;
  }

  clearAlertTimer();

  if (autoSendDelaySeconds <= 0) {
    void deliverAlert(event, set, get);
    return;
  }

  const sendsAt = Date.now() + autoSendDelaySeconds * 1000;
  set({ alert: { status: 'scheduled', sendsAt, detail: null } });
  alertTimer = setTimeout(() => {
    alertTimer = null;
    // The emergency may have been resolved while the timer ran.
    const current = get().activeEvent;
    if (current && current.id === event.id) void deliverAlert(current, set, get);
  }, autoSendDelaySeconds * 1000);
}

type Setter = (partial: Partial<EmergencyState>) => void;
type Getter = () => EmergencyState;

/**
 * Post-trigger work: notification, location, sync. Each step is guarded so a
 * failure in one cannot prevent the others, and every step persists locally
 * before attempting the network.
 */
async function enrich(event: EmergencyEvent, set: Setter, get: Getter): Promise<void> {
  const notificationId = await notifyEmergencyActive(event.createdAt);
  if (get().activeEvent?.id === event.id) set({ notificationId });

  // The alert deliberately waits for location. Saying where someone is, is most
  // of the value of the message, and `captureLocation` is already capped at 10 s
  // with a last-known-position fallback — so the wait is bounded and the delay
  // is never open-ended.
  set({
    alert: {
      status: 'awaitingLocation',
      sendsAt: null,
      detail: 'Waiting for your location before messaging your contacts.',
    },
  });

  let current = event;
  try {
    current = await attachLocation(event);
  } catch (error) {
    // A throw here used to leave the event with neither a location nor a
    // recorded reason, which left the UI showing "Getting your location…"
    // indefinitely while the alert went out without coordinates.
    logger.error(SCOPE, 'Location step failed', error);
    current = { ...event, location: null, locationFailure: 'UNAVAILABLE', synced: false };
  }
  if (get().activeEvent?.id === event.id) set({ activeEvent: current });

  scheduleAlert(current, set, get);

  void syncEvent(current);
}
