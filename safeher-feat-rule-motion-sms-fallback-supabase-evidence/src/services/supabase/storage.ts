import { File } from 'expo-file-system';

import { getFirebaseAuth } from '@/services/firebase/app';
import { SUPABASE_EVIDENCE_BUCKET } from '@/features/evidence/evidencePaths';

/**
 * Supabase Storage, called over its REST API.
 *
 * No supabase-js: three requests do not justify a dependency, and `File.upload`
 * streams the clip from disk natively rather than reading it into JS memory.
 *
 * Users sign in with Firebase, not Supabase. The project trusts Firebase as a
 * third-party auth provider, so every request carries the user's Firebase ID
 * token, and the storage policies (supabase/setup.sql) admit a request only
 * when that token's uid matches the first folder of the object key.
 *
 * The publishable key is not a secret — like the Firebase web config it ships
 * in every client, and grants nothing by itself.
 */

export const URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

/** How long a playback link stays valid. Short: it is a bearer URL. */
const SIGNED_URL_SECONDS = 60 * 10;

export function isSupabaseConfigured(): boolean {
  return URL.length > 0 && PUBLISHABLE_KEY.length > 0;
}

export class StorageError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function headers(): Promise<Record<string, string>> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new StorageError('Not signed in.', 401);
  return {
    apikey: PUBLISHABLE_KEY,
    Authorization: `Bearer ${await user.getIdToken()}`,
  };
}

function objectUrl(key: string): string {
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  return `${URL}/storage/v1/object/${SUPABASE_EVIDENCE_BUCKET}/${encoded}`;
}

/**
 * Uploads a local file.
 *
 * Never overwrites: the bucket has no update policy, so a recording cannot be
 * replaced — with silence, say — by whoever holds an unlocked phone. A retry
 * that finds the clip already there counts as success.
 */
export async function uploadObject(localUri: string, key: string, contentType: string): Promise<void> {
  const result = await new File(localUri).upload(objectUrl(key), {
    httpMethod: 'POST',
    headers: { ...(await headers()), 'Content-Type': contentType },
    mimeType: contentType,
  });
  if (isAlreadyStored(result.status, result.body)) return;
  if (result.status < 200 || result.status >= 300) {
    throw new StorageError(`Upload failed (${result.status}): ${result.body ?? ''}`, result.status);
  }
}

/** Supabase reports an existing object as 409, or as 400 with "Duplicate". */
export function isAlreadyStored(status: number, body: string | undefined): boolean {
  return status === 409 || (status === 400 && /duplicate|already exists/i.test(body ?? ''));
}

/** A short-lived link the audio player can stream from. */
export async function signedUrl(key: string): Promise<string> {
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(
    `${URL}/storage/v1/object/sign/${SUPABASE_EVIDENCE_BUCKET}/${encoded}`,
    {
      method: 'POST',
      headers: { ...(await headers()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS }),
    }
  );
  if (!response.ok) {
    throw new StorageError(`Could not sign (${response.status})`, response.status);
  }
  const { signedURL } = (await response.json()) as { signedURL: string };
  return `${URL}/storage/v1${signedURL}`;
}

export async function deleteObject(key: string): Promise<void> {
  const response = await fetch(`${URL}/storage/v1/object/${SUPABASE_EVIDENCE_BUCKET}`, {
    method: 'DELETE',
    headers: { ...(await headers()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [key] }),
  });
  if (!response.ok) {
    throw new StorageError(`Could not delete (${response.status})`, response.status);
  }
}
