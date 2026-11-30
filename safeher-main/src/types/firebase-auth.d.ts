import type { Persistence, ReactNativeAsyncStorage } from 'firebase/auth';

/**
 * Module augmentation for `getReactNativePersistence`.
 *
 * Why this file exists: `firebase/auth` is `export * from '@firebase/auth'`.
 * Metro resolves `@firebase/auth` through its `react-native` export condition
 * to `dist/rn/index.js`, which DOES export `getReactNativePersistence` — so the
 * function is present at runtime. TypeScript, however, follows the unconditional
 * `types` entry in firebase's export map to the web declarations, where it is
 * not declared. The symbol is therefore real but invisible to the compiler.
 *
 * The top-level import above is load-bearing: without it this file would be a
 * script rather than a module, and `declare module` would REPLACE the Firebase
 * types instead of extending them.
 *
 * Verified against firebase@12.18.0. On upgrade, delete this file and run
 * `npm run typecheck` — if it still passes, upstream has fixed the export map.
 */
declare module 'firebase/auth' {
  export function getReactNativePersistence(
    storage: ReactNativeAsyncStorage
  ): Persistence;
}
