import { create } from 'zustand';

import { saveSettings, subscribeToSettings } from '@/features/settings/settingsService';
import { DEFAULT_SETTINGS, type SafetySettings } from '@/types/settings';
import { logger } from '@/utils/logger';

interface SettingsState {
  settings: SafetySettings;
  loading: boolean;
  error: string | null;
  subscribe: (uid: string) => () => void;
  /**
   * Applies a change optimistically, then persists. The snapshot listener is
   * the source of truth, so a rejected write is corrected on the next snapshot.
   */
  update: (uid: string, patch: Partial<Omit<SafetySettings, 'updatedAt'>>) => Promise<void>;
  reset: () => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: { ...DEFAULT_SETTINGS },
  loading: true,
  error: null,

  subscribe: (uid) => {
    set({ loading: true, error: null });
    return subscribeToSettings(
      uid,
      (settings) => set({ settings, loading: false, error: null }),
      () => set({ loading: false, error: 'Could not load your settings.' })
    );
  },

  update: async (uid, patch) => {
    const previous = get().settings;
    set({ settings: { ...previous, ...patch }, error: null });
    try {
      await saveSettings(uid, patch);
    } catch (error) {
      logger.error('settingsStore', 'Failed to save settings', error);
      set({ settings: previous, error: 'Could not save that change. Try again.' });
    }
  },

  reset: () => set({ settings: { ...DEFAULT_SETTINGS }, loading: true, error: null }),
}));
