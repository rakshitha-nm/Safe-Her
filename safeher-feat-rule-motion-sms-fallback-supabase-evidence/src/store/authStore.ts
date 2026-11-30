import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { create } from 'zustand';

import { fetchProfile } from '@/features/auth/authService';
import { decideRole, describeRoleMismatch, parseRole } from '@/features/auth/roles';
import { isFirebaseConfigured, missingConfigKeys } from '@/services/firebase/config';
import { getFirebaseAuth } from '@/services/firebase/app';
import type { UserProfile, UserRole } from '@/types/user';
import { logger } from '@/utils/logger';

const SCOPE = 'authStore';

export type AuthStatus = 'initialising' | 'signedIn' | 'signedOut' | 'misconfigured';

/** Remembered per account so a relaunch can route at once, even offline. */
const roleKey = (uid: string) => `safeher.role.${uid}`;

async function readCachedRole(uid: string): Promise<UserRole | null> {
  try {
    const value = await AsyncStorage.getItem(roleKey(uid));
    return value === null ? null : parseRole(value);
  } catch {
    return null;
  }
}

function cacheRole(uid: string, role: UserRole): void {
  void AsyncStorage.setItem(roleKey(uid), role).catch(() => {});
}

interface AuthState {
  status: AuthStatus;
  user: User | null;
  profile: UserProfile | null;
  /** Which half of the app this account sees. Null until signed in. */
  role: UserRole | null;
  /**
   * The role chosen on the welcome screen for the sign-in in progress. Set just
   * before signing in so the listener can refuse an account of the other role.
   */
  expectedRole: UserRole | null;
  /** Why the last sign-in was refused, shown on the sign-in screen. */
  roleError: string | null;
  configError: string | null;

  /** Subscribes to Firebase auth state. Returns an unsubscribe function. */
  initialize: () => () => void;
  refreshProfile: () => Promise<void>;
  setExpectedRole: (role: UserRole | null) => void;
  clearRoleError: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'initialising',
  user: null,
  profile: null,
  role: null,
  expectedRole: null,
  roleError: null,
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
          set({ status: 'signedOut', user: null, profile: null, role: null });
          return;
        }

        const expected = get().expectedRole;
        const cached = await readCachedRole(user.uid);

        if (!expected) {
          // A relaunch with a session already stored. The person may be in an
          // emergency with no signal, so the app must open now rather than wait
          // on the network. An account with no cached role predates caretakers
          // and is therefore a user.
          const role = cached ?? 'user';
          set({ status: 'signedIn', user, role });
          const profile = await fetchProfile(user);
          if (get().user?.uid !== user.uid) return;
          set({ profile });
          if (profile && profile.role !== role) set({ role: profile.role });
          if (profile) cacheRole(user.uid, profile.role);
          return;
        }

        // A sign-in or registration happening now, so the network is up. Wait
        // for the profile: routing a caretaker into the user's screens — or the
        // reverse — even briefly would start the wrong services.
        const profile = await fetchProfile(user);
        const decision = decideRole({ profile, expected, cached });
        set({ expectedRole: null });

        if (decision.kind === 'mismatch') {
          logger.info(SCOPE, `Refused ${expected} sign-in for a ${decision.actual} account`);
          set({ roleError: describeRoleMismatch(decision.actual) });
          await signOut(getFirebaseAuth()).catch(() => {});
          return;
        }

        cacheRole(user.uid, decision.role);
        set({ status: 'signedIn', user, profile, role: decision.role, roleError: null });
      },
      (error) => {
        logger.error(SCOPE, 'Auth state listener failed', error);
        set({ status: 'signedOut', user: null, profile: null, role: null });
      }
    );
  },

  refreshProfile: async () => {
    const { user } = get();
    if (!user) return;
    const profile = await fetchProfile(user);
    set({ profile });
    if (profile) cacheRole(user.uid, profile.role);
  },

  setExpectedRole: (expectedRole) => set({ expectedRole }),
  clearRoleError: () => set({ roleError: null }),
}));

/** The uid, but only for a protected user — never for a caretaker. */
export const selectUserUid = (s: AuthState): string | null =>
  s.role === 'user' ? (s.user?.uid ?? null) : null;

/** The uid, but only for a caretaker. */
export const selectCaretakerUid = (s: AuthState): string | null =>
  s.role === 'caretaker' ? (s.user?.uid ?? null) : null;
