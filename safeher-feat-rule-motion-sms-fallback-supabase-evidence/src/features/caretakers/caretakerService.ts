import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  writeBatch,
  setDoc,
} from 'firebase/firestore';

import {
  generateInviteCode,
  INVITE_TTL_MS,
  inviteProblem,
  describeInviteProblem,
} from '@/features/caretakers/inviteCode';
import { fromFirestoreEvent } from '@/features/emergency/remoteEvents';
import { getDb } from '@/services/firebase/app';
import type { EmergencyEvent } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'caretakerService';

/**
 * Linking caretakers to users, and the caretaker's read-only view of a user.
 *
 * Firestore layout (enforced by firestore.rules):
 *
 *   guardianInvites/{code}                 one-use invite she creates
 *   users/{herUid}/guardians/{caretakerUid} the link itself; she can remove it
 *   users/{caretakerUid}/linkedUsers/{herUid} the caretaker's own list of people
 *
 * The link is what grants access: the rules let a caretaker read her emergency
 * events only while `guardians/{caretakerUid}` exists. Her contacts, settings
 * and training data stay owner-only.
 */

/** Firestore: users/{herUid}/guardians/{caretakerUid}. */
export interface Guardian {
  guardianUid: string;
  guardianName: string;
  pushToken: string | null;
  createdAt: number;
}

/** Firestore: users/{caretakerUid}/linkedUsers/{herUid}. */
export interface LinkedUser {
  ownerUid: string;
  ownerName: string;
  linkedAt: number;
}

export interface Invite {
  code: string;
  expiresAt: number;
}

function randomByte(): number {
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } })
    .crypto;
  if (cryptoApi?.getRandomValues) return cryptoApi.getRandomValues(new Uint8Array(1))[0];
  // Hermes ships no Web Crypto. The code is single-use and lives fifteen
  // minutes, so an attacker would have to predict the generator's state within
  // that window; acceptable for this, not for anything long-lived.
  return Math.floor(Math.random() * 256);
}

/** Creates a fresh invite for the signed-in user. */
export async function createInvite(ownerUid: string, ownerName: string): Promise<Invite> {
  const code = generateInviteCode(randomByte);
  const expiresAt = Date.now() + INVITE_TTL_MS;
  await setDoc(doc(getDb(), 'guardianInvites', code), {
    ownerUid,
    ownerName: ownerName.slice(0, 60) || 'SafeHer user',
    expiresAt,
  });
  return { code, expiresAt };
}

/** Withdraws an unused invite. Best-effort: an expired one is harmless. */
export async function cancelInvite(code: string): Promise<void> {
  await deleteDoc(doc(getDb(), 'guardianInvites', code)).catch((error) =>
    logger.debug(SCOPE, 'Could not delete invite', error)
  );
}

export class InviteError extends Error {}

/**
 * Links the signed-in caretaker to the invite's owner.
 *
 * One atomic batch: the invite is marked used, the link is created and the
 * caretaker's own list is updated together. The rules check the invite inside
 * that same batch, so a code cannot be redeemed twice even by two caretakers at
 * the same moment.
 */
export async function redeemInvite(
  code: string,
  caretakerUid: string,
  caretakerName: string
): Promise<LinkedUser> {
  const db = getDb();
  const inviteRef = doc(db, 'guardianInvites', code);
  const snapshot = await getDoc(inviteRef);
  const data = snapshot.exists() ? snapshot.data() : null;
  const invite = data
    ? {
        ownerUid: String(data.ownerUid),
        ownerName: typeof data.ownerName === 'string' ? data.ownerName : 'SafeHer user',
        expiresAt: Number(data.expiresAt),
        usedBy: typeof data.usedBy === 'string' ? data.usedBy : null,
      }
    : null;

  const problem = inviteProblem(invite, caretakerUid, Date.now());
  if (problem || !invite) throw new InviteError(describeInviteProblem(problem ?? 'NOT_FOUND'));

  const guardianRef = doc(db, 'users', invite.ownerUid, 'guardians', caretakerUid);
  const existing = await getDoc(guardianRef).catch(() => null);
  if (existing?.exists()) {
    throw new InviteError(`You are already linked to ${invite.ownerName}.`);
  }

  const now = Date.now();
  const linked: LinkedUser = { ownerUid: invite.ownerUid, ownerName: invite.ownerName, linkedAt: now };

  const batch = writeBatch(db);
  batch.update(inviteRef, { usedBy: caretakerUid, usedAt: now });
  batch.set(guardianRef, {
    guardianUid: caretakerUid,
    guardianName: caretakerName.slice(0, 60) || 'Caretaker',
    ownerUid: invite.ownerUid,
    inviteCode: code,
    pushToken: null,
    createdAt: now,
  });
  batch.set(doc(db, 'users', caretakerUid, 'linkedUsers', invite.ownerUid), linked);
  await batch.commit();
  return linked;
}

/** Her list of caretakers. */
export function subscribeToGuardians(
  ownerUid: string,
  onChange: (guardians: Guardian[]) => void,
  onError: (error: unknown) => void
): () => void {
  return onSnapshot(
    collection(getDb(), 'users', ownerUid, 'guardians'),
    (snapshot) =>
      onChange(
        snapshot.docs.map((d) => {
          const data = d.data();
          return {
            guardianUid: d.id,
            guardianName: typeof data.guardianName === 'string' ? data.guardianName : 'Caretaker',
            pushToken: typeof data.pushToken === 'string' ? data.pushToken : null,
            createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
          };
        })
      ),
    onError
  );
}

/**
 * Ends a link, from either side. Access stops the moment the guardian document
 * is gone; the caretaker's list entry is tidied up as well.
 */
export async function removeLink(ownerUid: string, caretakerUid: string): Promise<void> {
  const db = getDb();
  await deleteDoc(doc(db, 'users', ownerUid, 'guardians', caretakerUid));
  await deleteDoc(doc(db, 'users', caretakerUid, 'linkedUsers', ownerUid)).catch((error) =>
    logger.debug(SCOPE, 'Could not tidy the caretaker list entry', error)
  );
}

/** The caretaker's list of people. */
export function subscribeToLinkedUsers(
  caretakerUid: string,
  onChange: (users: LinkedUser[]) => void,
  onError: (error: unknown) => void
): () => void {
  return onSnapshot(
    collection(getDb(), 'users', caretakerUid, 'linkedUsers'),
    (snapshot) =>
      onChange(
        snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              ownerUid: d.id,
              ownerName: typeof data.ownerName === 'string' ? data.ownerName : 'SafeHer user',
              linkedAt: typeof data.linkedAt === 'number' ? data.linkedAt : 0,
            };
          })
          .sort((a, b) => a.linkedAt - b.linkedAt)
      ),
    onError
  );
}

/** How many of her events a caretaker follows live. */
export const CARETAKER_EVENT_LIMIT = 20;

/**
 * Her recent emergencies, live. Her phone writes a fresh position to the event
 * about every ten seconds during an emergency, so this is also the live
 * location feed.
 */
export function subscribeToOwnerEvents(
  ownerUid: string,
  onChange: (events: EmergencyEvent[]) => void,
  onError: (error: unknown) => void
): () => void {
  return onSnapshot(
    query(
      collection(getDb(), 'users', ownerUid, 'emergencyEvents'),
      orderBy('createdAt', 'desc'),
      limit(CARETAKER_EVENT_LIMIT)
    ),
    (snapshot) =>
      onChange(
        snapshot.docs
          .map((d) => fromFirestoreEvent(d.id, d.data(), ownerUid))
          .filter((event): event is EmergencyEvent => event !== null)
      ),
    onError
  );
}

/** Stores the caretaker's push token on each link so her phone can reach them. */
export async function savePushToken(
  ownerUid: string,
  caretakerUid: string,
  pushToken: string
): Promise<void> {
  await updateDoc(doc(getDb(), 'users', ownerUid, 'guardians', caretakerUid), { pushToken });
}

/** True for Firestore's "the rules said no" — here, a link that was removed. */
export function isPermissionDenied(error: unknown): boolean {
  return (error as { code?: string })?.code === 'permission-denied';
}
