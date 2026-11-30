import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseError, getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getReactNativePersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

import { getFirebaseConfig } from './config';

/**
 * Single Firebase initialisation point for the whole app.
 *
 * Initialisation is lazy and idempotent: Fast Refresh re-runs module bodies and
 * calling initializeApp/initializeAuth twice throws, so both are guarded.
 */

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (appInstance) return appInstance;
  appInstance = getApps().length > 0 ? getApp() : initializeApp(getFirebaseConfig());
  return appInstance;
}

/**
 * Auth with AsyncStorage persistence, so a signed-in user survives an app
 * restart. Without explicit persistence the RN SDK falls back to in-memory and
 * silently signs the user out on every launch.
 *
 * `getReactNativePersistence` only exists in Firebase's `react-native` build.
 * If a bundler change ever caused the web build to be picked instead, the
 * symbol would be undefined and persistence would fail silently — so we check
 * for it explicitly and fail loudly rather than degrade without saying so.
 */
export function getFirebaseAuth(): Auth {
  if (authInstance) return authInstance;
  const app = getFirebaseApp();

  if (typeof getReactNativePersistence !== 'function') {
    throw new Error(
      'Firebase resolved to its web build, so auth state cannot be persisted. ' +
        'Check that Metro is resolving @firebase/auth through its "react-native" ' +
        'export condition.'
    );
  }

  try {
    authInstance = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    // Auth was already initialised on a previous Fast Refresh pass. Any other
    // failure is real and must not be swallowed.
    if (error instanceof FirebaseError && error.code === 'auth/already-initialized') {
      authInstance = getAuth(app);
    } else {
      throw error;
    }
  }
  return authInstance;
}

export function getDb(): Firestore {
  if (dbInstance) return dbInstance;
  dbInstance = getFirestore(getFirebaseApp());
  return dbInstance;
}
