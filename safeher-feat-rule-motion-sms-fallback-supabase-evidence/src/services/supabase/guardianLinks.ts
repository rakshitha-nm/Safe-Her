import { headers, isSupabaseConfigured, StorageError, URL as SUPABASE_URL } from '@/services/supabase/storage';
import { logger } from '@/utils/logger';

/**
 * A copy of her caretaker links, kept in Supabase.
 *
 * Recordings live in Supabase Storage, and Supabase cannot see Firestore — so
 * the storage policy that lets a caretaker play her clips (supabase/setup.sql)
 * checks this table instead. Only she can add or remove rows for herself, and
 * her phone keeps it matching her Firestore `guardians` list.
 */

const SCOPE = 'guardianLinks';
const TABLE = `${SUPABASE_URL}/rest/v1/guardian_links`;

async function request(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(await headers()), 'Content-Type': 'application/json', ...init.headers },
  });
  if (!response.ok) {
    throw new StorageError(
      `guardian_links ${init.method} failed (${response.status}): ${await response.text()}`,
      response.status
    );
  }
  return response;
}

async function listGuardianUids(ownerUid: string): Promise<string[]> {
  const response = await request(
    `${TABLE}?select=guardian_uid&owner_uid=eq.${encodeURIComponent(ownerUid)}`,
    { method: 'GET' }
  );
  const rows = (await response.json()) as { guardian_uid: string }[];
  return rows.map((row) => row.guardian_uid);
}

/**
 * Makes the table match her current caretakers. Safe to call on every change;
 * a failure is logged and tried again next time.
 */
export async function reconcileGuardianLinks(
  ownerUid: string,
  guardianUids: string[]
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const stored = new Set(await listGuardianUids(ownerUid));
    const wanted = new Set(guardianUids);

    const toAdd = guardianUids.filter((uid) => !stored.has(uid));
    if (toAdd.length > 0) {
      await request(TABLE, {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(toAdd.map((guardian_uid) => ({ owner_uid: ownerUid, guardian_uid }))),
      });
    }

    for (const uid of stored) {
      if (wanted.has(uid)) continue;
      await request(
        `${TABLE}?owner_uid=eq.${encodeURIComponent(ownerUid)}&guardian_uid=eq.${encodeURIComponent(uid)}`,
        { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
      );
    }
  } catch (error) {
    logger.warn(SCOPE, 'Could not sync caretaker access to recordings', error);
  }
}
