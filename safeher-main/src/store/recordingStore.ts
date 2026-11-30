import { create } from 'zustand';

export type RecordingState =
  | 'idle'
  | 'starting'
  | 'recording'
  | 'saving'
  | 'saved'
  | 'denied'
  | 'failed';

interface RecordingStoreState {
  state: RecordingState;
  /** Which event this recording belongs to. */
  eventId: string | null;
  startedAt: number | null;
  /** Seconds recorded, updated while running. */
  elapsed: number;
  error: string | null;

  begin: (eventId: string) => void;
  setState: (state: RecordingState, error?: string | null) => void;
  tick: (elapsed: number) => void;
  reset: () => void;
}

export const useRecordingStore = create<RecordingStoreState>((set) => ({
  state: 'idle',
  eventId: null,
  startedAt: null,
  elapsed: 0,
  error: null,

  begin: (eventId) =>
    set({ state: 'starting', eventId, startedAt: Date.now(), elapsed: 0, error: null }),

  setState: (state, error = null) => set({ state, error }),

  tick: (elapsed) => set({ elapsed }),

  reset: () => set({ state: 'idle', eventId: null, startedAt: null, elapsed: 0, error: null }),
}));
