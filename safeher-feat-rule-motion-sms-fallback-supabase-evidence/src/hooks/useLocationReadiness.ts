import { useEffect } from 'react';
import { Alert, AppState } from 'react-native';

import { describeProblem } from '@/features/location/locationReadinessPolicy';
import { useLocationReadinessStore } from '@/store/locationReadinessStore';

/**
 * Watches whether location is actually usable, and offers the fix.
 *
 * Re-checked whenever the app returns to the foreground, because the common path
 * is prompt → settings → back. Without that the warning would still be showing
 * after the user had already fixed it.
 *
 * The dialog is raised **once per app session**. A safety app has a real reason
 * to ask, but re-asking on every visit trains people to dismiss it unread, which
 * is worse than not asking.
 */
export function useLocationReadiness(autoPrompt = true) {
  const readiness = useLocationReadinessStore((s) => s.readiness);
  const checking = useLocationReadinessStore((s) => s.checking);
  const prompted = useLocationReadinessStore((s) => s.prompted);
  const refresh = useLocationReadinessStore((s) => s.refresh);
  const markPrompted = useLocationReadinessStore((s) => s.markPrompted);
  const resolve = useLocationReadinessStore((s) => s.resolve);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  useEffect(() => {
    if (!autoPrompt || checking || readiness.ready || prompted) return;
    markPrompted();

    const copy = describeProblem(readiness.problem);
    Alert.alert(copy.title, copy.message, [
      { text: 'Not now', style: 'cancel' },
      { text: copy.actionLabel, onPress: () => void resolve() },
    ]);
  }, [autoPrompt, checking, readiness, prompted, markPrompted, resolve]);

  return { readiness, checking, refresh, resolve, copy: describeProblem(readiness.problem) };
}
