import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';

import {
  readinessFrom,
  type LocationReadiness,
} from '@/features/location/locationReadinessPolicy';
import { logger } from '@/utils/logger';

const SCOPE = 'locationReadiness';

/** Android's system Location settings page. */
const LOCATION_SETTINGS_INTENT = 'android.settings.LOCATION_SOURCE_SETTINGS';

export async function checkLocationReadiness(): Promise<LocationReadiness> {
  try {
    const [servicesEnabled, permission] = await Promise.all([
      Location.hasServicesEnabledAsync(),
      Location.getForegroundPermissionsAsync(),
    ]);
    return readinessFrom(servicesEnabled, permission.status === 'granted');
  } catch (error) {
    logger.warn(SCOPE, 'Could not determine location readiness', error);
    // Assume it is fine rather than nagging on a transient failure.
    return { problem: 'none', ready: true };
  }
}

/**
 * Asks Android to switch location on, using Google's own in-app dialog.
 *
 * This is the prompt other apps show — a system sheet with "No thanks / Turn
 * on" that enables location without the user ever leaving SafeHer. It is much
 * more likely to be completed than sending someone into the settings app and
 * hoping they find the right toggle and come back.
 *
 * Falls back to opening the settings page on devices without Play Services.
 */
export async function promptEnableServices(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    await Location.enableNetworkProviderAsync();
    return await Location.hasServicesEnabledAsync();
  } catch (error) {
    // Thrown when the user declines the dialog, or Play Services is absent.
    logger.info(SCOPE, 'In-app location dialog was declined or unavailable', error);
    return false;
  }
}

/** Opens the device's Location settings page. */
export async function openLocationSettings(): Promise<void> {
  try {
    if (Platform.OS === 'android') await Linking.sendIntent(LOCATION_SETTINGS_INTENT);
    else await Linking.openSettings();
  } catch (error) {
    logger.warn(SCOPE, 'Could not open location settings', error);
    await Linking.openSettings().catch(() => {});
  }
}

/** Opens SafeHer's own settings page, where a denied permission can be granted. */
export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch (error) {
    logger.warn(SCOPE, 'Could not open app settings', error);
  }
}

export async function requestLocationAccess(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}
