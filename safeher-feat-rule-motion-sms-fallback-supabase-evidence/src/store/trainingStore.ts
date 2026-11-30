import { create } from 'zustand';

import {
  deleteSession as deleteSessionRow,
  listSessions,
  saveSession,
  summarise,
  type DatasetSummary,
} from '@/features/training/trainingService';
import { uploadSessions, type UploadProgress } from '@/features/training/uploadService';
import type { TrainingSample, TrainingSession } from '@/types/training';
import { logger } from '@/utils/logger';

const SCOPE = 'trainingStore';

interface TrainingState {
  sessions: TrainingSession[];
  loading: boolean;
  uploading: boolean;
  progress: UploadProgress | null;
  error: string | null;
  notice: string | null;

  load: (userId: string) => Promise<void>;
  record: (
    session: Omit<TrainingSession, 'status' | 'uploadedAt'>,
    samples: TrainingSample[]
  ) => Promise<void>;
  remove: (userId: string, sessionId: string) => Promise<void>;
  upload: (userId: string) => Promise<void>;
  clearMessages: () => void;
  summary: () => DatasetSummary;
}

export const useTrainingStore = create<TrainingState>((set, get) => ({
  sessions: [],
  loading: true,
  uploading: false,
  progress: null,
  error: null,
  notice: null,

  load: async (userId) => {
    try {
      set({ sessions: await listSessions(userId), loading: false });
    } catch (error) {
      logger.error(SCOPE, 'Could not read saved sessions', error);
      set({ loading: false, error: 'Could not read saved sessions.' });
    }
  },

  record: async (session, samples) => {
    try {
      await saveSession(session, samples);
      await get().load(session.userId);
      set({
        notice: `Recorded ${samples.length} samples as ${session.label}.`,
        error: null,
      });
    } catch (error) {
      logger.error(SCOPE, 'Could not save the session', error);
      set({ error: 'Could not save the session.' });
    }
  },

  remove: async (userId, sessionId) => {
    try {
      await deleteSessionRow(sessionId);
      await get().load(userId);
    } catch (error) {
      logger.error(SCOPE, 'Could not delete the session', error);
      set({ error: 'Could not delete that session.' });
    }
  },

  upload: async (userId) => {
    set({ uploading: true, error: null, notice: null, progress: null });
    const outcome = await uploadSessions(get().sessions, (progress) => set({ progress }));
    set({ uploading: false, progress: null });

    if (outcome.ok) {
      set({
        notice:
          outcome.sessions === 0
            ? 'Everything is already on the server.'
            : `Sent ${outcome.sessions} session(s), ${outcome.samples.toLocaleString()} samples. ` +
              `Download them on your PC with: python ml-training/src/download_dataset.py`,
      });
    } else {
      set({ error: outcome.reason });
    }
    await get().load(userId);
  },

  clearMessages: () => set({ error: null, notice: null }),

  summary: () => summarise(get().sessions),
}));
