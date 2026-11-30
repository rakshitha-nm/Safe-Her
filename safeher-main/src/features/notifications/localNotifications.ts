import { logger } from '@/utils/logger';

const SCOPE = 'localNotifications';

/**
 * On-device notifications only.
 *
 * Remote push to trusted contacts is not possible without those contacts
 * installing SafeHer — see docs/technical-limitations.md. These notifications go
 * to the user's own device so an emergency stays visible after backgrounding.
 *
 * The module is loaded lazily and every entry point tolerates its absence.
 * `expo-notifications` throws on import in Expo Go (remote push was removed in
 * SDK 53), and this module is reached from the root layout — so a module-scope
 * import would take the entire app down rather than disabling one notification.
 */

type NotificationsModule = typeof import('expo-notifications');

let cachedModule: NotificationsModule | null | undefined;
let handlerInstalled = false;

function getNotifications(): NotificationsModule | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedModule = require('expo-notifications') as NotificationsModule;
  } catch (error) {
    logger.warn(SCOPE, 'expo-notifications unavailable (Expo Go?)', error);
    cachedModule = null;
    return null;
  }

  // Installing the handler is also deferred: doing it at module scope is what
  // crashed the app in Expo Go.
  if (!handlerInstalled) {
    try {
      cachedModule.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      handlerInstalled = true;
    } catch (error) {
      logger.warn(SCOPE, 'Could not install the notification handler', error);
    }
  }

  return cachedModule;
}

/** True when notifications can be posted at all on this build. */
export function notificationsAvailable(): boolean {
  return getNotifications() !== null;
}

export async function requestNotificationPermission(): Promise<boolean> {
  const notifications = getNotifications();
  if (!notifications) return false;
  try {
    const existing = await notifications.getPermissionsAsync();
    if (existing.granted) return true;
    const requested = await notifications.requestPermissionsAsync();
    return requested.granted;
  } catch (error) {
    logger.warn(SCOPE, 'Notification permission request failed', error);
    return false;
  }
}

/**
 * Notifications are a convenience, never a dependency: a failure here must not
 * interrupt the emergency workflow, so this resolves rather than throwing.
 */
/** Routes a notification tap can restore. Kept narrow on purpose. */
export type NotificationRoute = '/emergency/verification' | '/emergency/active';

export interface EmergencyNotificationData {
  route: NotificationRoute;
  eventId: string | null;
}

/**
 * Warns that a possible emergency is being verified.
 *
 * Deliberately vague: a notification preview is visible on a locked screen to
 * anyone nearby, so it says a check is needed without naming what was detected
 * or where the user is.
 */
export async function notifyThreatDetected(
  secondsRemaining: number
): Promise<string | null> {
  const notifications = getNotifications();
  if (!notifications) return null;
  try {
    if (!(await requestNotificationPermission())) return null;
    return await notifications.scheduleNotificationAsync({
      content: {
        title: 'SafeHer — are you safe?',
        body: `Possible emergency detected. Tap to cancel within ${secondsRemaining}s.`,
        sticky: true,
        priority: notifications.AndroidNotificationPriority.MAX,
        data: { route: '/emergency/verification', eventId: null } satisfies EmergencyNotificationData,
      },
      trigger: null,
    });
  } catch (error) {
    logger.warn(SCOPE, 'Could not post the verification notification', error);
    return null;
  }
}

export async function notifyEmergencyActive(when: number, eventId: string | null = null): Promise<string | null> {
  const notifications = getNotifications();
  if (!notifications) return null;
  try {
    if (!(await requestNotificationPermission())) return null;
    return await notifications.scheduleNotificationAsync({
      content: {
        title: 'SafeHer emergency active',
        body: `Started at ${new Date(when).toLocaleTimeString()}. Open SafeHer to alert your contacts or mark yourself safe.`,
        sticky: true,
        priority: notifications.AndroidNotificationPriority.MAX,
        data: { route: '/emergency/active', eventId } satisfies EmergencyNotificationData,
      },
      trigger: null,
    });
  } catch (error) {
    logger.warn(SCOPE, 'Could not post the emergency notification', error);
    return null;
  }
}

export async function dismissNotification(id: string | null): Promise<void> {
  if (!id) return;
  const notifications = getNotifications();
  if (!notifications) return;
  try {
    await notifications.dismissNotificationAsync(id);
  } catch (error) {
    logger.debug(SCOPE, 'Could not dismiss notification', error);
  }
}

/**
 * The route a notification tap should restore, or null.
 *
 * Used on launch so opening from a notification lands on the emergency screen
 * rather than the home screen — which would hide the very thing the
 * notification was about.
 */
export function routeFromResponse(response: unknown): NotificationRoute | null {
  const data = (response as { notification?: { request?: { content?: { data?: unknown } } } })
    ?.notification?.request?.content?.data as EmergencyNotificationData | undefined;
  if (!data || typeof data.route !== 'string') return null;
  return data.route === '/emergency/verification' || data.route === '/emergency/active'
    ? data.route
    : null;
}

/** Subscribes to taps. Returns an unsubscribe function, or a no-op. */
export function onNotificationTapped(
  handler: (route: NotificationRoute) => void
): () => void {
  const notifications = getNotifications();
  if (!notifications) return () => {};
  try {
    const subscription = notifications.addNotificationResponseReceivedListener((response) => {
      const route = routeFromResponse(response);
      if (route) handler(route);
    });
    return () => subscription.remove();
  } catch (error) {
    logger.warn(SCOPE, 'Could not subscribe to notification taps', error);
    return () => {};
  }
}
