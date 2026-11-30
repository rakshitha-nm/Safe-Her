/**
 * Where an evidence clip lives.
 *
 * Pure and free of Firebase imports so it can be tested directly. Evidence is
 * stored on the device by default — Cloud Storage for Firebase requires the
 * Blaze billing plan — and uploaded only when a bucket exists, so both kinds of
 * path coexist and must be told apart to play or delete a clip.
 */

export const EVIDENCE_DIRNAME = 'evidence';

/** Local clips are `file://` URIs; uploaded ones are bucket-relative paths. */
export function isRemotePath(path: string): boolean {
  return !path.startsWith('file:');
}

export function remoteEvidencePath(
  userId: string,
  eventId: string,
  filename: string
): string {
  return `${EVIDENCE_DIRNAME}/${userId}/${eventId}/${filename}`;
}
