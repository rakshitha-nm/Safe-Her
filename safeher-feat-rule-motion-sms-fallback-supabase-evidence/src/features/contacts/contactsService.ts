import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

import { getDb } from '@/services/firebase/app';
import { toMillis } from '@/services/firebase/timestamps';
import type { ContactDraft, EmergencyContact } from '@/types/contact';
import { logger } from '@/utils/logger';
import { normalisePhone } from '@/utils/validation';

const SCOPE = 'contactsService';

function contactsRef(uid: string) {
  return collection(getDb(), 'users', uid, 'contacts');
}

function fromSnapshot(snap: QueryDocumentSnapshot<DocumentData>): EmergencyContact {
  const d = snap.data();
  return {
    id: snap.id,
    name: (d.name as string | undefined) ?? '',
    phone: (d.phone as string | undefined) ?? '',
    email: (d.email as string | null | undefined) ?? null,
    relationship: (d.relationship as string | undefined) ?? '',
    isEmergencyContact: (d.isEmergencyContact as boolean | undefined) ?? true,
    pushToken: (d.pushToken as string | null | undefined) ?? null,
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

/**
 * Live subscription to the contact list. Returns an unsubscribe function.
 * Ordered by name so the list does not reshuffle as contacts are edited.
 */
export function subscribeToContacts(
  uid: string,
  onChange: (contacts: EmergencyContact[]) => void,
  onError: (error: unknown) => void
): () => void {
  return onSnapshot(
    query(contactsRef(uid), orderBy('name')),
    (snapshot) => onChange(snapshot.docs.map(fromSnapshot)),
    (error) => {
      logger.error(SCOPE, 'Contact subscription failed', error);
      onError(error);
    }
  );
}

function toDocument(draft: ContactDraft) {
  const email = draft.email?.trim();
  return {
    name: draft.name.trim(),
    phone: normalisePhone(draft.phone),
    email: email ? email : null,
    relationship: draft.relationship.trim(),
    isEmergencyContact: draft.isEmergencyContact,
  };
}

export async function createContact(uid: string, draft: ContactDraft): Promise<string> {
  const ref = await addDoc(contactsRef(uid), {
    ...toDocument(draft),
    pushToken: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateContact(
  uid: string,
  contactId: string,
  draft: ContactDraft
): Promise<void> {
  await updateDoc(doc(getDb(), 'users', uid, 'contacts', contactId), {
    ...toDocument(draft),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteContact(uid: string, contactId: string): Promise<void> {
  await deleteDoc(doc(getDb(), 'users', uid, 'contacts', contactId));
}

/** Contacts that will actually be alerted during an emergency. */
export function alertableContacts(contacts: EmergencyContact[]): EmergencyContact[] {
  return contacts.filter((c) => c.isEmergencyContact);
}
