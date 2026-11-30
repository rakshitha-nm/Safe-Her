/**
 * What is wrong with location, and what to say about it.
 *
 * Pure and free of native imports so the wording and the decision can be tested
 * directly. The two problems need genuinely different handling, and conflating
 * them is why so many apps send people to the wrong settings screen:
 *
 *  - **servicesOff** — the device's location toggle is off. Fixable in-app via
 *    Google's own dialog, without leaving SafeHer.
 *  - **permissionDenied** — the user refused SafeHer specifically. Android will
 *    not show the prompt again after a permanent denial, so the only route is
 *    the app's settings page.
 */

export type LocationProblem = 'none' | 'servicesOff' | 'permissionDenied';

export interface LocationReadiness {
  problem: LocationProblem;
  ready: boolean;
}

export interface ProblemCopy {
  title: string;
  message: string;
  actionLabel: string;
  /** Whether the fix can happen in-app, or needs the settings app. */
  action: 'enableServices' | 'openAppSettings' | 'none';
}

export function describeProblem(problem: LocationProblem): ProblemCopy {
  switch (problem) {
    case 'servicesOff':
      return {
        title: 'Turn on location',
        message:
          'SafeHer needs location switched on so your trusted contacts know where you are during an emergency. Without it, an alert can only say that something happened, not where.',
        actionLabel: 'Turn on',
        action: 'enableServices',
      };
    case 'permissionDenied':
      return {
        title: 'Allow location access',
        message:
          'SafeHer cannot access your location. It is read only when an emergency is triggered, never tracked in the background — but without it an alert cannot say where you are.\n\nOpen settings and allow Location for SafeHer.',
        actionLabel: 'Open settings',
        action: 'openAppSettings',
      };
    default:
      return { title: '', message: '', actionLabel: '', action: 'none' };
  }
}

/**
 * Services are checked before permission on purpose: with the device toggle off,
 * a permission prompt is answerable but useless, so the user would grant access
 * and still get no location.
 */
export function readinessFrom(
  servicesEnabled: boolean,
  permissionGranted: boolean
): LocationReadiness {
  if (!servicesEnabled) return { problem: 'servicesOff', ready: false };
  if (!permissionGranted) return { problem: 'permissionDenied', ready: false };
  return { problem: 'none', ready: true };
}
