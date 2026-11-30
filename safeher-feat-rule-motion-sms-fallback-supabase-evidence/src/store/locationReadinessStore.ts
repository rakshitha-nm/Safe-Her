import { create } from 'zustand';

import {
  checkLocationReadiness,
  openAppSettings,
  openLocationSettings,
  promptEnableServices,
  requestLocationAccess,
} from '@/features/location/locationReadiness';
import type { LocationReadiness } from '@/features/location/locationReadinessPolicy';

interface LocationReadinessState {
  readiness: LocationReadiness;
  checking: boolean;
  /** True once the session's single automatic prompt has been shown. */
  prompted: boolean;

  refresh: () => Promise<LocationReadiness>;
  markPrompted: () => void;
  /** Runs the best available fix for the current problem. */
  resolve: () => Promise<void>;
}

export const useLocationReadinessStore = create<LocationReadinessState>((set, get) => ({
  readiness: { problem: 'none', ready: true },
  checking: true,
  prompted: false,

  refresh: async () => {
    const readiness = await checkLocationReadiness();
    set({ readiness, checking: false });
    return readiness;
  },

  markPrompted: () => set({ prompted: true }),

  resolve: async () => {
    const current = await checkLocationReadiness();

    if (current.problem === 'servicesOff') {
      // Google's in-app dialog first: it fixes the problem without the user ever
      // leaving SafeHer, so it is far more likely to be completed than sending
      // someone into the settings app and hoping they come back.
      if (await promptEnableServices()) {
        await get().refresh();
        return;
      }
      await openLocationSettings();
      return;
    }

    if (current.problem === 'permissionDenied') {
      // The normal prompt works unless the denial was permanent, in which case
      // Android silently returns denied and settings is the only route left.
      if (await requestLocationAccess()) {
        await get().refresh();
        return;
      }
      await openAppSettings();
    }
  },
}));
