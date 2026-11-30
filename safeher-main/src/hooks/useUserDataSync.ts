import { useEffect } from 'react';

import { useAuthStore } from '@/store/authStore';
import { useContactsStore } from '@/store/contactsStore';
import { useEmergencyStore } from '@/store/emergencyStore';
import { useSettingsStore } from '@/store/settingsStore';

/**
 * Keeps contacts and settings subscribed for the signed-in user.
 *
 * Mounted once at the root so that every screen — including the emergency
 * screens, which must not wait on a network read — reads from an already
 * populated store.
 */
export function useUserDataSync(): void {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const subscribeContacts = useContactsStore((s) => s.subscribe);
  const resetContacts = useContactsStore((s) => s.reset);
  const subscribeSettings = useSettingsStore((s) => s.subscribe);
  const resetSettings = useSettingsStore((s) => s.reset);
  const verificationSeconds = useSettingsStore((s) => s.settings.verificationSeconds);
  const recoverEmergency = useEmergencyStore((s) => s.recover);
  const loadHistory = useEmergencyStore((s) => s.loadHistory);
  const resetEmergency = useEmergencyStore((s) => s.reset);
  const setVerificationSeconds = useEmergencyStore((s) => s.setVerificationSeconds);

  useEffect(() => {
    if (!uid) {
      resetContacts();
      resetSettings();
      resetEmergency();
      return;
    }
    const unsubscribeContacts = subscribeContacts(uid);
    const unsubscribeSettings = subscribeSettings(uid);

    // An emergency left open when the app was killed must come back, and any
    // event that never reached Firestore is retried here. History waits on
    // recovery because recovery closes out abandoned emergencies, and a list
    // read before that still shows them as active.
    void (async () => {
      await recoverEmergency(uid);
      await loadHistory(uid);
    })();

    return () => {
      unsubscribeContacts();
      unsubscribeSettings();
    };
  }, [
    uid,
    subscribeContacts,
    subscribeSettings,
    resetContacts,
    resetSettings,
    resetEmergency,
    recoverEmergency,
    loadHistory,
  ]);

  // The countdown length lives in settings but is owned by the machine.
  useEffect(() => {
    setVerificationSeconds(verificationSeconds);
  }, [verificationSeconds, setVerificationSeconds]);
}
