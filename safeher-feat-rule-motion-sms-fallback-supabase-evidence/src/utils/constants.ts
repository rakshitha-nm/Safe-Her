/**
 * Tunable constants.
 *
 * Nothing here is a validated threshold. These are engineering defaults chosen
 * to be reasonable and cheap to change; the ones that affect detection are tuned
 * against measured data in Phase 9 and reported with their false-positive rate.
 */

/** Accelerometer/gyroscope sampling. Android caps sensors at 200 Hz (API 31+). */
export const SAMPLE_RATE_HZ = 50;
export const SAMPLE_INTERVAL_MS = Math.round(1000 / SAMPLE_RATE_HZ);

/** 128 samples at 50 Hz = 2.56 s, the standard window for human-activity models. */
export const WINDOW_SIZE = 128;

/** Run inference twice a second rather than every sample: 50 Hz inference would
 *  burn battery for no gain, since activities last far longer than 20 ms. */
export const INFERENCE_INTERVAL_MS = 500;

/** Buffer holds ~10 s, enough for several overlapping windows and a debug plot. */
export const BUFFER_CAPACITY = SAMPLE_RATE_HZ * 10;

/** A gap longer than this means the OS stopped delivering samples. */
export const SAMPLE_GAP_THRESHOLD_MS = 1000;
