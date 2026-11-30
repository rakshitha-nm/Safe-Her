import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

import { getDb, getFirebaseAuth } from '@/services/firebase/app';
import { parseRole } from '@/features/auth/roles';
import { toMillis } from '@/services/firebase/timestamps';
import type { RegistrationInput, UserProfile } from '@/types/user';
import { logger } from '@/utils/logger';
import { normalisePhone } from '@/utils/validation';

const SCOPE = 'authService';

/**
 * Creates the account, then its profile document.
 *
 * If the profile write fails (offline, rules), the auth account still exists.
 * We surface that rather than deleting the account, because the profile is
 * re-creatable on next sign-in via `ensureProfile` and silently destroying a
 * just-created account is worse than an incomplete profile.
 */
export async function register(input: RegistrationInput): Promise<User> {
  const auth = getFirebaseAuth();
  const credential = await createUserWithEmailAndPassword(
    auth,
    input.email.trim(),
    input.password
  );

  const name = input.name.trim();
  await updateProfile(credential.user, { displayName: name });

  try {
    await writeProfile(credential.user.uid, {
      name,
      email: input.email.trim(),
      phone: normalisePhone(input.phone),
      role: input.role,
    });
  } catch (error) {
    logger.error(SCOPE, 'Profile document write failed after account creation', error);
    throw error;
  }

  return credential.user;
}

export async function login(email: string, password: string): Promise<User> {
  const auth = getFirebaseAuth();
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function logout(): Promise<void> {
  await signOut(getFirebaseAuth());
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(getFirebaseAuth(), email.trim());
}

async function writeProfile(
  uid: string,
  data: Pick<UserProfile, 'name' | 'email' | 'phone' | 'role'>
): Promise<void> {
  await setDoc(
    doc(getDb(), 'users', uid),
    { uid, ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    { merge: true }
  );
}

/**
 * Reads the profile for a signed-in user. Returns null when the document is
 * missing or unreachable — the app must remain usable offline, so a failed
 * profile read is not treated as a failed sign-in.
 */
export async function fetchProfile(user: User): Promise<UserProfile | null> {
  try {
    const snapshot = await getDoc(doc(getDb(), 'users', user.uid));
    if (!snapshot.exists()) {
      logger.warn(SCOPE, 'No profile document for signed-in user');
      return null;
    }
    const data = snapshot.data();
    return {
      uid: user.uid,
      name: (data.name as string | undefined) ?? user.displayName ?? '',
      email: (data.email as string | undefined) ?? user.email ?? '',
      phone: (data.phone as string | undefined) ?? '',
      role: parseRole(data.role),
      createdAt: toMillis(data.createdAt),
      updatedAt: toMillis(data.updatedAt),
    };
  } catch (error) {
    logger.warn(SCOPE, 'Profile read failed; continuing without it', error);
    return null;
  }
}

/** Updates the editable fields of a profile. Email changes are not offered. */
export async function updateUserProfile(
  uid: string,
  changes: { name: string; phone: string }
): Promise<void> {
  const name = changes.name.trim();
  await updateDoc(doc(getDb(), 'users', uid), {
    name,
    phone: normalisePhone(changes.phone),
    updatedAt: serverTimestamp(),
  });

  const current = getFirebaseAuth().currentUser;
  if (current && current.uid === uid) {
    await updateProfile(current, { displayName: name });
  }
}
