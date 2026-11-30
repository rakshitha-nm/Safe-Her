import AsyncStorage from '@react-native-async-storage/async-storage';

import { logger } from '@/utils/logger';

const SCOPE = 'monitoringPreference';
const KEY = 'safeher.monitoringEnabled.v1';

/**
 * Whether the user wants monitoring running.
 *
 * Stored on the device rather than in the synced settings document, for two
 * reasons. It is a statement about *this phone* — its sensors, its microphone,
 * its battery — so a tablet signed into the same account should not inherit it.
 * And it has to be readable before Firestore has loaded, since the whole point
 * is to resume monitoring at launch without waiting on the network.
 *
 * Absent means "never chosen", which is treated as off: a safety feature must be
 * switched on deliberately the first time, so the user knows it is running.
 */

export async function readMonitoringPreference(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === 'true';
  } catch (error) {
    logger.warn(SCOPE, 'Could not read the monitoring preference', error);
    return false;
  }
}

export async function writeMonitoringPreference(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, enabled ? 'true' : 'false');
    logger.info(SCOPE, `Monitoring preference saved as ${enabled ? 'on' : 'off'}`);
  } catch (error) {
    // Never fatal: failing to remember the choice must not stop monitoring now.
    logger.warn(SCOPE, 'Could not save the monitoring preference', error);
  }
}
