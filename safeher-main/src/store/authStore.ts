import { onAuthStateChanged, type User } from 'firebase/auth';
import { create } from 'zustand';

import { fetchProfile } from '@/features/auth/authService';
import { isFirebaseConfigured, missingConfigKeys } from '@/services/firebase/config';
import { getFirebaseAuth } from '@/services/firebase/app';
import type { UserProfile } from '@/types/user';
import { logger } from '@/utils/logger';

const SCOPE = 'authStore';

export type AuthStatus = 'initialising' | 'signedIn' | 'signedOut' | 'misconfigured';

interface AuthState {
  status: AuthStatus;
  user: User | null;
  profile: UserProfile | null;
  configError: string | null;

  /** Subscribes to Firebase auth state. Returns an unsubscribe function. */
  initialize: () => () => void;
  refreshProfile: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'initialising',
  user: null,
  profile: null,
  configError: null,

  initialize: () => {
    if (!isFirebaseConfigured()) {
      const keys = missingConfigKeys().join(', ');
      // Deliberately a warning, not an error. An unconfigured checkout is an
      // expected first-run state, and the UI already renders a setup screen
      // explaining it — logging at error level would stack React Native's red
      // LogBox overlay on top of that screen and make setup look like a crash.
      logger.warn(SCOPE, `Firebase config incomplete: ${keys}. See .env.`);
      set({
        status: 'misconfigured',
        configError:
          `Firebase is not configured yet.\n\nMissing: ${keys}\n\n` +
          `Copy .env.example to .env, fill in your Firebase web config, then run ` +
          `npx expo start --clear`,
      });
      return () => {};
    }

    return onAuthStateChanged(
      getFirebaseAuth(),
      async (user) => {
        if (!user) {
          set({ status: 'signedOut', user: null, profile: null });
          return;
        }
        // Show the app as soon as identity is known; the profile is
        // supplementary and may be unavailable offline.
        set({ status: 'signedIn', user });
        const profile = await fetchProfile(user);
        if (get().user?.uid === user.uid) set({ profile });
      },
      (error) => {
        logger.error(SCOPE, 'Auth state listener failed', error);
        set({ status: 'signedOut', user: null, profile: null });
      }
    );
  },

  refreshProfile: async () => {
    const { user } = get();
    if (!user) return;
    set({ profile: await fetchProfile(user) });
  },
}));
