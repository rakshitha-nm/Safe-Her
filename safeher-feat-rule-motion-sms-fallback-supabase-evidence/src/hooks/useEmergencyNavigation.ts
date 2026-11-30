import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';

import { onNotificationTapped } from '@/features/notifications/localNotifications';

import { useEmergencyStore } from '@/store/emergencyStore';

/**
 * Sends the user to the right screen when the emergency phase changes.
 *
 * Navigation lives here rather than inside the store so that the state machine
 * stays free of React and routing, and can be tested without either.
 */
export function useEmergencyNavigation(): void {
  const phase = useEmergencyStore((s) => s.machine.phase);
  const startedAt = useEmergencyStore((s) => s.machine.verificationStartedAt);
  const pathname = usePathname();

  // Identifies one countdown episode. Without it, re-entering VERIFYING pushed
  // another verification screen each time, and the user had to cancel every
  // copy that had stacked up.
  const shownFor = useRef<number | null>(null);

  useEffect(() => {
    if (phase !== 'VERIFYING') {
      shownFor.current = null;
      return;
    }
    if (shownFor.current === startedAt) return;
    if (pathname === '/emergency/verification') {
      shownFor.current = startedAt;
      return;
    }
    shownFor.current = startedAt;
    router.push('/emergency/verification');
  }, [phase, startedAt, pathname]);

  // Opening from a notification must land on the emergency, not the home
  // screen — showing home would hide the very thing the notification was about.
  useEffect(() => {
    return onNotificationTapped((route) => {
      router.push(route);
    });
  }, []);
}
