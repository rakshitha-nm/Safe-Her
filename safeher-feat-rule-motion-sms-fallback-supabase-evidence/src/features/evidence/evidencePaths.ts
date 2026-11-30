/**
 * Where an evidence clip lives.
 *
 * Pure and free of network imports so it can be tested directly. A clip is
 * always written to the device first; once uploaded, its entry on the event is
 * swapped for a Supabase path, and the local copy is kept as a cache. Three
 * kinds of path can therefore appear in `evidencePaths`:
 *
 *   file:///…/evidence/<eventId>/audio-1.m4a    on this device only
 *   supabase:<userId>/<eventId>/audio-1.m4a     uploaded to Supabase Storage
 *   evidence/<userId>/<eventId>/audio-1.m4a     legacy Firebase Storage path
 */

export const EVIDENCE_DIRNAME = 'evidence';

/** The Supabase Storage bucket that holds evidence. */
export const SUPABASE_EVIDENCE_BUCKET = 'evidence';

const SUPABASE_PREFIX = 'supabase:';

/** Local clips are `file://` URIs; everything else lives on a server. */
export function isRemotePath(path: string): boolean {
  return !path.startsWith('file:');
}

export function isSupabasePath(path: string): boolean {
  return path.startsWith(SUPABASE_PREFIX);
}

/** Legacy Firebase Storage path. Kept so old events still resolve. */
export function remoteEvidencePath(userId: string, eventId: string, filename: string): string {
  return `${EVIDENCE_DIRNAME}/${userId}/${eventId}/${filename}`;
}

/**
 * The path recorded on an event for a clip uploaded to Supabase.
 *
 * The object key starts with the owner's Firebase uid: the storage policies in
 * supabase/setup.sql allow access only when that first folder equals the `sub`
 * of the caller's Firebase token.
 */
export function supabaseEvidencePath(userId: string, eventId: string, filename: string): string {
  return `${SUPABASE_PREFIX}${userId}/${eventId}/${filename}`;
}

/** The object key inside the bucket, e.g. `<userId>/<eventId>/audio-1.m4a`. */
export function supabaseObjectKey(path: string): string {
  return path.slice(SUPABASE_PREFIX.length);
}

/** Event id and filename from any of the three path kinds. */
export function clipIdentity(path: string): { eventId: string; filename: string } | null {
  const parts = (isSupabasePath(path) ? supabaseObjectKey(path) : path).split('/').filter(Boolean);
  if (parts.length < 2) return null;
  return { eventId: parts[parts.length - 2], filename: parts[parts.length - 1] };
}

/** Replaces one clip's path on an event, keeping order and dropping duplicates. */
export function replaceEvidencePath(paths: string[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const path of paths) {
    const next = path === from ? to : path;
    if (!out.includes(next)) out.push(next);
  }
  return out;
}
