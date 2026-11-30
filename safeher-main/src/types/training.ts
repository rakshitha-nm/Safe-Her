/**
 * Training data collection.
 *
 * A *session* is one continuous recording of one labelled action. Sessions are
 * the unit of everything: storage, upload, deletion, and — critically — the
 * train/test split. Sensor samples within a session are highly correlated, so
 * splitting rows at random would put near-duplicates on both sides and report an
 * accuracy that measures memorisation. See docs/ml.md.
 */

/** Configurable. Adding a class here is the only change needed on the app side. */
export const TRAINING_LABELS = [
  'NORMAL',
  'WALKING',
  'RUNNING',
  'FALL',
  'SUDDEN_MOVEMENT',
  'STRUGGLE_LIKE',
  'ABNORMAL',
] as const;

export type TrainingLabel = (typeof TRAINING_LABELS)[number];

export const TRAINING_LABEL_DESCRIPTIONS: Record<TrainingLabel, string> = {
  NORMAL: 'Sitting, standing, phone in pocket',
  WALKING: 'Ordinary walking pace',
  RUNNING: 'Jogging or running',
  FALL: 'A fall to the ground',
  SUDDEN_MOVEMENT: 'A sharp jolt, grab or shove',
  STRUGGLE_LIKE: 'Repeated irregular thrashing',
  ABNORMAL: 'Anything else that is not ordinary movement',
};

export type SessionStatus = 'RECORDED' | 'UPLOADING' | 'UPLOADED' | 'FAILED';

export interface TrainingSession {
  id: string;
  userId: string;
  label: TrainingLabel;
  /** Who performed the action. Splitting happens by subject first, then session. */
  subject: string;
  deviceId: string;
  createdAt: number;
  durationMs: number;
  sampleCount: number;
  status: SessionStatus;
  /** Set once the session has reached Firestore. */
  uploadedAt: number | null;
}

/** Sensor units match SensorSample exactly — see types/sensor.ts. */
export interface TrainingSample {
  t: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

/**
 * Wire format for one sample: a fixed-order tuple rather than an object.
 *
 * Firestore caps a document at 1 MiB and stores every field name in every
 * document. Objects with seven repeated keys per sample burn most of that budget
 * on the strings "ax", "ay", … — the tuple form is roughly five times smaller.
 */
export type SampleTuple = [number, number, number, number, number, number, number];

export const SAMPLE_TUPLE_ORDER = ['t', 'ax', 'ay', 'az', 'gx', 'gy', 'gz'] as const;

export function toTuple(sample: TrainingSample): SampleTuple {
  return [sample.t, sample.ax, sample.ay, sample.az, sample.gx, sample.gy, sample.gz];
}

export function fromTuple(tuple: SampleTuple): TrainingSample {
  const [t, ax, ay, az, gx, gy, gz] = tuple;
  return { t, ax, ay, az, gx, gy, gz };
}

/** Values per sample. Always `SAMPLE_TUPLE_ORDER.length`; named for the wire format. */
export const SAMPLE_TUPLE_WIDTH = SAMPLE_TUPLE_ORDER.length;

/**
 * Flattens samples into one long list of numbers for the wire.
 *
 * **Firestore rejects nested arrays outright**, so a chunk cannot hold a list of
 * 7-value rows — `WriteBatch.set()` throws "Nested arrays are not supported"
 * before anything reaches the network. Flattening sidesteps that without giving
 * up the tuple encoding: the reader slices the list back into rows using
 * `SAMPLE_TUPLE_WIDTH`, and the field names are still stored once per session
 * as `sampleOrder` rather than once per sample.
 */
export function flattenSamples(samples: TrainingSample[]): number[] {
  const values: number[] = new Array(samples.length * SAMPLE_TUPLE_WIDTH);
  for (let i = 0; i < samples.length; i += 1) {
    const tuple = toTuple(samples[i]);
    for (let j = 0; j < SAMPLE_TUPLE_WIDTH; j += 1) {
      values[i * SAMPLE_TUPLE_WIDTH + j] = tuple[j];
    }
  }
  return values;
}

/**
 * Rebuilds samples from a flattened chunk.
 *
 * A length that is not a whole number of samples means the chunk was truncated,
 * which must be an error rather than a silently shorter recording — the PC
 * pipeline makes the same check on its side.
 */
export function unflattenSamples(values: number[]): TrainingSample[] {
  if (values.length % SAMPLE_TUPLE_WIDTH !== 0) {
    throw new Error(
      `Chunk holds ${values.length} values, not a multiple of ${SAMPLE_TUPLE_WIDTH}`
    );
  }
  const samples: TrainingSample[] = [];
  for (let i = 0; i < values.length; i += SAMPLE_TUPLE_WIDTH) {
    samples.push(fromTuple(values.slice(i, i + SAMPLE_TUPLE_WIDTH) as SampleTuple));
  }
  return samples;
}

/**
 * Samples per Firestore document. At ~80 bytes a tuple this is well inside the
 * 1 MiB limit with room for a document that grows a little.
 */
export const SAMPLES_PER_CHUNK = 1000;

/** Shortest useful session: one 128-sample window plus margin. */
export const MIN_SESSION_SAMPLES = 150;
