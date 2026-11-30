import { create } from 'zustand';

import { subscribeToContacts } from '@/features/contacts/contactsService';
import type { EmergencyContact } from '@/types/contact';

interface ContactsState {
  contacts: EmergencyContact[];
  loading: boolean;
  error: string | null;
  /** Starts the live subscription. Returns an unsubscribe function. */
  subscribe: (uid: string) => () => void;
  reset: () => void;
}

export const useContactsStore = create<ContactsState>((set) => ({
  contacts: [],
  loading: true,
  error: null,

  subscribe: (uid) => {
    set({ loading: true, error: null });
    return subscribeToContacts(
      uid,
      (contacts) => set({ contacts, loading: false, error: null }),
      () =>
        set({
          loading: false,
          error: 'Could not load your contacts. Check your connection.',
        })
    );
  },

  reset: () => set({ contacts: [], loading: true, error: null }),
}));
