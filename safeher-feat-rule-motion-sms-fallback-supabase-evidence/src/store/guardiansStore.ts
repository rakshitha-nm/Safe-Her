import { create } from 'zustand';

import { subscribeToGuardians, type Guardian } from '@/features/caretakers/caretakerService';
import { reconcileGuardianLinks } from '@/services/supabase/guardianLinks';

/** Her caretakers — the people whose dashboards follow her emergencies. */
interface GuardiansState {
  guardians: Guardian[];
  loading: boolean;
  error: string | null;
  subscribe: (ownerUid: string) => () => void;
  reset: () => void;
}

export const useGuardiansStore = create<GuardiansState>((set) => ({
  guardians: [],
  loading: true,
  error: null,

  subscribe: (ownerUid) => {
    set({ loading: true, error: null });
    return subscribeToGuardians(
      ownerUid,
      (guardians) => {
        set({ guardians, loading: false, error: null });
        // Recording access follows the Firestore list. A caretaker who linked
        // while her app was closed gets access the next time it runs.
        void reconcileGuardianLinks(
          ownerUid,
          guardians.map((g) => g.guardianUid)
        );
      },
      () => set({ loading: false, error: 'Could not load your caretakers.' })
    );
  },

  reset: () => set({ guardians: [], loading: true, error: null }),
}));
