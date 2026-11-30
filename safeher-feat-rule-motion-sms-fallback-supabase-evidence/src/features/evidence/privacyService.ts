import { collection, deleteDoc, doc, getDocs } from 'firebase/firestore';

import { getDatabase } from '@/database/sqlite';
import { deleteEvidence } from '@/features/evidence/evidenceService';
import { isDeletable } from '@/features/evidence/deletionPolicy';
import { getDb } from '@/services/firebase/app';
import type { EmergencyEvent } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'privacyService';

export interface DeletionSummary {
  deleted: number;
  /** Events that exist but are not yet eligible for deletion. */
  withheld: number;
  failed: number;
}

/**
 * Deletes the user's emergency history, subject to the same delay the security
 * rules enforce. Attempting to delete a recent event would simply be rejected by
 * the server, so it is filtered here too and reported honestly as "withheld"
 * rather than silently skipped.
 */
export async function deleteEmergencyHistory(
  userId: string,
  events: EmergencyEvent[]
): Promise<DeletionSummary> {
  const now = Date.now();
  const summary: DeletionSummary = { deleted: 0, withheld: 0, failed: 0 };

  for (const event of events) {
    if (!isDeletable(event, now)) {
      summary.withheld += 1;
      continue;
    }
    try {
      // Evidence first: a deleted event with orphaned audio still in Storage
      // would be the worst outcome of a partial failure.
      for (const path of event.evidencePaths) {
        await deleteEvidence(path).catch((error) => {
          logger.warn(SCOPE, `Could not delete evidence at ${path}`, error);
        });
      }
      await deleteDoc(doc(getDb(), 'users', userId, 'emergencyEvents', event.id));

      const db = await getDatabase();
      await db.runAsync('DELETE FROM emergency_events WHERE id = ?', [event.id]);
      summary.deleted += 1;
    } catch (error) {
      logger.error(SCOPE, `Could not delete event ${event.id}`, error);
      summary.failed += 1;
    }
  }

  return summary;
}

/** Removes every trusted contact. Immediate — contacts carry no audit value. */
export async function deleteAllContacts(userId: string): Promise<number> {
  const snapshot = await getDocs(collection(getDb(), 'users', userId, 'contacts'));
  let deleted = 0;
  for (const contactDoc of snapshot.docs) {
    await deleteDoc(contactDoc.ref);
    deleted += 1;
  }
  return deleted;
}

/** Clears local data only. Used when signing out on a shared device. */
export async function clearLocalData(userId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM emergency_events WHERE user_id = ?', [userId]);
  logger.info(SCOPE, 'Cleared local emergency history');
}
