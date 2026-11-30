import * as Location from 'expo-location';

import type { CapturedLocation, LocationFailure } from '@/types/emergency';
import { logger } from '@/utils/logger';

const SCOPE = 'locationService';

export type LocationResult =
  | { ok: true; location: CapturedLocation; approximate: boolean }
  | { ok: false; failure: LocationFailure; message: string };

/** Default cap on how long an emergency will wait for a fix. */
export const LOCATION_TIMEOUT_MS = 10_000;

export async function hasLocationPermission(): Promise<boolean> {
  const { status } = await Location.getForegroundPermissionsAsync();
  return status === 'granted';
}

/**
 * Asks for foreground location.
 *
 * Requested from the Safe Mode screen alongside the reason it is needed, rather
 * than at the moment of an emergency — a prompt appearing mid-emergency is the
 * worst possible time to ask, and a denial there loses the location entirely.
 */
export async function requestLocationPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

function toCaptured(position: Location.LocationObject): CapturedLocation {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy,
    capturedAt: position.timestamp,
  };
}

/**
 * Captures a position for an emergency event.
 *
 * Never throws and never blocks indefinitely. A GPS fix can take far longer than
 * an emergency can afford to wait, so on timeout this falls back to the last
 * known position and flags it as approximate. If even that is unavailable the
 * failure reason is returned so the event can record *why* location is missing
 * rather than leaving a silent null.
 */
export async function captureLocation(
  timeoutMs: number = LOCATION_TIMEOUT_MS
): Promise<LocationResult> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') {
      const requested = await Location.requestForegroundPermissionsAsync();
      if (requested.status !== 'granted') {
        return {
          ok: false,
          failure: 'PERMISSION_DENIED',
          message: 'Location permission was denied.',
        };
      }
    }

    if (!(await Location.hasServicesEnabledAsync())) {
      return {
        ok: false,
        failure: 'DISABLED',
        message: 'Location services are switched off on this device.',
      };
    }

    const fix = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      timeoutMs
    );
    if (fix) return { ok: true, location: toCaptured(fix), approximate: false };

    logger.warn(SCOPE, 'Current position timed out; falling back to last known');
    const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
    if (lastKnown) return { ok: true, location: toCaptured(lastKnown), approximate: true };

    return {
      ok: false,
      failure: 'TIMEOUT',
      message: 'Could not get a location fix in time.',
    };
  } catch (error) {
    logger.error(SCOPE, 'Location capture failed', error);
    return {
      ok: false,
      failure: 'UNAVAILABLE',
      message: 'Location is unavailable on this device.',
    };
  }
}

/** Resolves null rather than rejecting, so the caller has one code path. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      }
    );
  });
}

/**
 * A link any contact can open, regardless of which maps app they use.
 *
 * Coordinates are cut to five decimals — about a metre, finer than any GPS fix
 * this app will see — because the raw values carry seven or more and this link
 * is spent inside a 160-character SMS.
 */
export function mapsLink(location: CapturedLocation): string {
  const lat = location.latitude.toFixed(5);
  const lng = location.longitude.toFixed(5);
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function formatCoordinates(location: CapturedLocation): string {
  return `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
}
