import { create } from 'zustand';

import type {
  InferenceSnapshot,
  MonitoringCapability,
} from '@/features/threat/monitoringService';
import { monitoringService } from '@/features/threat/monitoringService';
import {
  readMonitoringPreference,
  writeMonitoringPreference,
} from '@/features/safety/monitoringPreference';
import type { SafetySettings } from '@/types/settings';
import {
  emptyStats,
  recordAssessment,
  type SessionStats,
} from '@/features/threat/sessionStats';
import type { ThreatAssessment } from '@/types/threat';

interface SafetyState {
  monitoring: boolean;
  starting: boolean;
  capability: MonitoringCapability | null;
  assessment: ThreatAssessment | null;
  /** Latest model output and smoothing state, for the debug screen. */
  inference: InferenceSnapshot | null;
  stats: SessionStats;
  error: string | null;
  /** What the user last chose. Null until read from storage. */
  preferenceEnabled: boolean | null;

  /** Reads the saved preference so the caller can decide whether to resume. */
  loadPreference: () => Promise<boolean>;
  start: (
    settings: SafetySettings,
    onAssessment: (a: ThreatAssessment) => void,
    options?: { silent?: boolean; remember?: boolean }
  ) => Promise<void>;
  stop: () => Promise<void>;
  clearStats: () => void;
  reset: () => void;
}

export const useSafetyStore = create<SafetyState>((set) => ({
  monitoring: false,
  starting: false,
  capability: null,
  assessment: null,
  inference: null,
  stats: emptyStats(),
  preferenceEnabled: null,
  error: null,

  loadPreference: async () => {
    const enabled = await readMonitoringPreference();
    set({ preferenceEnabled: enabled });
    return enabled;
  },

  start: async (settings, onAssessment, options) => {
    set({ starting: true, error: null, stats: { ...emptyStats(), startedAt: Date.now() } });

    const started = await monitoringService.start(
      settings,
      {
      onAssessment: (assessment) => {
        set((state) => ({
          assessment,
          stats: recordAssessment(
            state.stats,
            assessment.level,
            assessment.score,
            assessment.reasons,
            Date.now()
          ),
        }));
        onAssessment(assessment);
      },
        onCapability: (capability) => set({ capability }),
        onInference: (inference) => set({ inference }),
        onError: (message) => set({ error: message }),
      },
      options?.silent ?? false
    );

    // Only a deliberate choice is remembered. A silent resume that fails must
    // not rewrite the preference to off, or one bad launch would quietly
    // disable monitoring for good.
    if (options?.remember !== false && started) {
      set({ preferenceEnabled: true });
      void writeMonitoringPreference(true);
    }

    set({
      monitoring: started,
      starting: false,
      error: started ? null : 'Monitoring could not start. See the detector status below.',
    });
  },

  stop: async () => {
    await monitoringService.stop();
    set({ monitoring: false, assessment: null, inference: null, preferenceEnabled: false });
    // Switching off is always deliberate, so it is always remembered.
    void writeMonitoringPreference(false);
  },

  clearStats: () => set({ stats: emptyStats() }),

  reset: () =>
    set({
      monitoring: false,
      starting: false,
      capability: null,
      assessment: null,
      inference: null,
      stats: emptyStats(),
      error: null,
    }),
}));
