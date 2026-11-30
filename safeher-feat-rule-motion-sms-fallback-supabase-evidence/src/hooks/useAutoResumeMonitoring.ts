import { useEffect, useRef } from 'react';

import { selectUserUid, useAuthStore } from '@/store/authStore';
import { useMonitoring } from '@/hooks/useMonitoring';
import { useSafetyStore } from '@/store/safetyStore';
import { useSettingsStore } from '@/store/settingsStore';

/**
 * Restores monitoring at launch if the user had it on.
 *
 * A safety feature the user must remember to switch on every time is not much of
 * a safety feature — but it must never switch *itself* on. Only a previously
 * saved "on" resumes; absent or "off" stays off.
 *
 * Waits for settings to load first, because the voice languages and verification
 * countdown come from there and starting without them would use defaults the
 * user did not choose.
 */
export function useAutoResumeMonitoring(): void {
  const uid = useAuthStore(selectUserUid);
  const settingsLoading = useSettingsStore((s) => s.loading);
  const monitoring = useSafetyStore((s) => s.monitoring);
  const starting = useSafetyStore((s) => s.starting);
  const loadPreference = useSafetyStore((s) => s.loadPreference);
  const { resume } = useMonitoring();

  const attempted = useRef(false);

  useEffect(() => {
    if (!uid) {
      // A different sign-in should get its own chance to resume.
      attempted.current = false;
      return;
    }
    if (settingsLoading || monitoring || starting || attempted.current) return;

    attempted.current = true;
    void loadPreference().then((enabled) => {
      if (enabled) void resume();
    });
  }, [uid, settingsLoading, monitoring, starting, loadPreference, resume]);
}
