import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';

import { getDb } from '@/services/firebase/app';
import { mergeWithDefaults } from '@/features/settings/settingsPolicy';
import type { SafetySettings } from '@/types/settings';
import { logger } from '@/utils/logger';

const SCOPE = 'settingsService';
const SETTINGS_DOC_ID = 'preferences';

function settingsRef(uid: string) {
  return doc(getDb(), 'users', uid, 'settings', SETTINGS_DOC_ID);
}

export function subscribeToSettings(
  uid: string,
  onChange: (settings: SafetySettings) => void,
  onError: (error: unknown) => void
): () => void {
  return onSnapshot(
    settingsRef(uid),
    (snapshot) => onChange(mergeWithDefaults(snapshot.data())),
    (error) => {
      logger.error(SCOPE, 'Settings subscription failed', error);
      onError(error);
    }
  );
}

/** Writes changed fields. Merges, so concurrent edits do not clobber each other. */
export async function saveSettings(
  uid: string,
  patch: Partial<Omit<SafetySettings, 'updatedAt'>>
): Promise<void> {
  await setDoc(settingsRef(uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
}

export { mergeWithDefaults };
