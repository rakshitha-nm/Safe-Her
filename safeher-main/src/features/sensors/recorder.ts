import { Directory, File, Paths } from 'expo-file-system';

import type { SensorSample } from '@/types/sensor';
import { logger } from '@/utils/logger';

const SCOPE = 'recorder';
const RECORDINGS_DIRNAME = 'safeher-recordings';

/**
 * Writes recorded sensor sessions as CSV for the Python training pipeline.
 *
 * The filename carries the subject id because the training split is made by
 * subject — see ml-training/src/dataset.py. Without it, windows from one person
 * would land on both sides of the split and the reported accuracy would measure
 * memorisation.
 */

export const CSV_HEADER = 't,ax,ay,az,gx,gy,gz';

export function toCsv(samples: SensorSample[]): string {
  const lines = [CSV_HEADER];
  for (const s of samples) {
    lines.push(
      `${s.t},${s.ax.toFixed(6)},${s.ay.toFixed(6)},${s.az.toFixed(6)},` +
        `${s.gx.toFixed(6)},${s.gy.toFixed(6)},${s.gz.toFixed(6)}`
    );
  }
  return lines.join('\n');
}

/** `<subject>__<label>-<timestamp>.csv`, matching the trainer's expected pattern. */
export function recordingFilename(subject: string, label: string, when: number): string {
  const safeSubject = subject.trim().replace(/[^A-Za-z0-9]/g, '') || 'unknown';
  const stamp = new Date(when).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${safeSubject}__${label}-${stamp}.csv`;
}

export interface SavedRecording {
  uri: string;
  filename: string;
  sampleCount: number;
}

export async function saveRecording(
  samples: SensorSample[],
  subject: string,
  label: string
): Promise<SavedRecording> {
  if (samples.length === 0) throw new Error('Nothing was recorded.');

  const directory = new Directory(Paths.cache, RECORDINGS_DIRNAME);
  if (!directory.exists) directory.create({ intermediates: true });

  const filename = recordingFilename(subject, label, samples[0].t);
  const file = new File(directory, filename);
  file.create({ overwrite: true });
  file.write(toCsv(samples));

  logger.info(SCOPE, `Saved ${samples.length} samples to ${filename}`);
  return { uri: file.uri, filename, sampleCount: samples.length };
}
