/** Firestore: users/{uid}/contacts/{contactId} — owner-private. */
export interface EmergencyContact {
  id: string;
  name: string;
  /** E.164, e.g. +919876543210. Normalised on write. */
  phone: string;
  /** Optional. Used for email alerts when Cloud Functions are deployed. */
  email: string | null;
  relationship: string;
  /**
   * Whether this contact is alerted during an emergency. A contact can be
   * stored without being on the alert list.
   */
  isEmergencyContact: boolean;
  /** Expo push token, set when this contact links their own SafeHer account. */
  pushToken: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ContactDraft = Pick<
  EmergencyContact,
  'name' | 'phone' | 'email' | 'relationship' | 'isEmergencyContact'
>;

export const RELATIONSHIP_SUGGESTIONS = [
  'Parent',
  'Sibling',
  'Partner',
  'Friend',
  'Relative',
  'Colleague',
  'Neighbour',
] as const;
