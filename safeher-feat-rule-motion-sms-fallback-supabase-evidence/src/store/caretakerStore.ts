import { create } from 'zustand';

import type { LinkedUser } from '@/features/caretakers/caretakerService';
import type { EmergencyEvent } from '@/types/emergency';

/** One linked person's feed on the caretaker's dashboard. */
export interface PersonFeed {
  events: EmergencyEvent[];
  loading: boolean;
  /** Set when her events cannot be read — usually because she removed the link. */
  error: string | null;
  accessRemoved: boolean;
}

interface CaretakerState {
  linked: LinkedUser[];
  linkedLoading: boolean;
  linkedError: string | null;
  feeds: Record<string, PersonFeed>;
  pushEnabled: boolean | null;

  setLinked: (linked: LinkedUser[]) => void;
  setLinkedError: (error: string) => void;
  setFeed: (ownerUid: string, feed: Partial<PersonFeed>) => void;
  dropFeed: (ownerUid: string) => void;
  setPushEnabled: (enabled: boolean) => void;
  reset: () => void;
}

const EMPTY_FEED: PersonFeed = { events: [], loading: true, error: null, accessRemoved: false };

export const useCaretakerStore = create<CaretakerState>((set) => ({
  linked: [],
  linkedLoading: true,
  linkedError: null,
  feeds: {},
  pushEnabled: null,

  setLinked: (linked) => set({ linked, linkedLoading: false, linkedError: null }),
  setLinkedError: (linkedError) => set({ linkedLoading: false, linkedError }),
  setFeed: (ownerUid, feed) =>
    set((s) => ({
      feeds: { ...s.feeds, [ownerUid]: { ...(s.feeds[ownerUid] ?? EMPTY_FEED), ...feed } },
    })),
  dropFeed: (ownerUid) =>
    set((s) => {
      const { [ownerUid]: _dropped, ...rest } = s.feeds;
      return { feeds: rest };
    }),
  setPushEnabled: (pushEnabled) => set({ pushEnabled }),
  reset: () =>
    set({ linked: [], linkedLoading: true, linkedError: null, feeds: {}, pushEnabled: null }),
}));

export function feedFor(feeds: Record<string, PersonFeed>, ownerUid: string): PersonFeed {
  return feeds[ownerUid] ?? EMPTY_FEED;
}
