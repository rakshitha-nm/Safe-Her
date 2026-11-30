import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { caretakerPushData } from '@/features/caretakers/caretakerPush';
import {
  isPermissionDenied,
  savePushToken,
  subscribeToLinkedUsers,
  subscribeToOwnerEvents,
} from '@/features/caretakers/caretakerService';
import {
  launchNotificationResponse,
  onAnyNotificationTapped,
  registerCaretakerPush,
} from '@/features/notifications/localNotifications';
import { selectCaretakerUid, useAuthStore } from '@/store/authStore';
import { useCaretakerStore } from '@/store/caretakerStore';
import { logger } from '@/utils/logger';

const SCOPE = 'caretakerSync';

function openFromNotification(response: unknown): void {
  const data = caretakerPushData(response);
  if (!data) return;
  router.push({
    pathname: '/caretaker/event/[ownerUid]/[eventId]',
    params: { ownerUid: data.ownerUid, eventId: data.eventId },
  });
}

/**
 * Keeps a caretaker's dashboard live.
 *
 * Mounted at the root, like useUserDataSync, so an alert arriving while the
 * caretaker is on any screen is already in the store. Does nothing unless the
 * signed-in account is a caretaker.
 */
export function useCaretakerSync(): void {
  const uid = useAuthStore(selectCaretakerUid);
  const linked = useCaretakerStore((s) => s.linked);
  const setLinked = useCaretakerStore((s) => s.setLinked);
  const setLinkedError = useCaretakerStore((s) => s.setLinkedError);
  const setFeed = useCaretakerStore((s) => s.setFeed);
  const dropFeed = useCaretakerStore((s) => s.dropFeed);
  const setPushEnabled = useCaretakerStore((s) => s.setPushEnabled);
  const reset = useCaretakerStore((s) => s.reset);

  /** One live event subscription per linked person. */
  const feeds = useRef(new Map<string, () => void>());
  const pushToken = useRef<string | null>(null);
  const tokenSavedFor = useRef(new Set<string>());

  // The list of people.
  useEffect(() => {
    if (!uid) {
      reset();
      return;
    }
    return subscribeToLinkedUsers(uid, setLinked, (error) => {
      logger.warn(SCOPE, 'Could not load linked people', error);
      setLinkedError('Could not load the people you look after. Check your connection.');
    });
  }, [uid, setLinked, setLinkedError, reset]);

  // One live feed per person, opened and closed as the list changes.
  useEffect(() => {
    const open = feeds.current;
    const wanted = new Set(uid ? linked.map((l) => l.ownerUid) : []);

    for (const [ownerUid, unsubscribe] of open) {
      if (wanted.has(ownerUid)) continue;
      unsubscribe();
      open.delete(ownerUid);
      dropFeed(ownerUid);
    }

    for (const ownerUid of wanted) {
      if (open.has(ownerUid)) continue;
      setFeed(ownerUid, { loading: true });
      open.set(
        ownerUid,
        subscribeToOwnerEvents(
          ownerUid,
          (events) => setFeed(ownerUid, { events, loading: false, error: null, accessRemoved: false }),
          (error) => {
            const removed = isPermissionDenied(error);
            setFeed(ownerUid, {
              loading: false,
              accessRemoved: removed,
              error: removed
                ? 'She has removed you as a caretaker.'
                : 'Could not load her emergencies. Check your connection.',
            });
          }
        )
      );
    }
  }, [uid, linked, setFeed, dropFeed]);

  // Close every feed on sign-out.
  useEffect(() => {
    if (uid) return;
    for (const unsubscribe of feeds.current.values()) unsubscribe();
    feeds.current.clear();
    pushToken.current = null;
    tokenSavedFor.current.clear();
  }, [uid]);

  // Push: register once per sign-in, then hand the token to every link.
  useEffect(() => {
    if (!uid || linked.length === 0) return;
    let cancelled = false;
    void (async () => {
      if (!pushToken.current) {
        pushToken.current = await registerCaretakerPush();
        if (cancelled) return;
        setPushEnabled(pushToken.current !== null);
      }
      const token = pushToken.current;
      if (!token) return;
      for (const { ownerUid } of linked) {
        if (tokenSavedFor.current.has(ownerUid)) continue;
        try {
          await savePushToken(ownerUid, uid, token);
          tokenSavedFor.current.add(ownerUid);
        } catch (error) {
          logger.warn(SCOPE, 'Could not save the push token on a link', error);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, linked, setPushEnabled]);

  // Tapping an alert opens that emergency — including the tap that launched
  // the app from a closed state.
  useEffect(() => {
    if (!uid) return;
    openFromNotification(launchNotificationResponse());
    return onAnyNotificationTapped(openFromNotification);
  }, [uid]);
}
