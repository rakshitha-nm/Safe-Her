import {
  describeProblem,
  readinessFrom,
  type LocationProblem,
} from '@/features/location/locationReadinessPolicy';

describe('readinessFrom', () => {
  it('is ready only when services are on and permission is granted', () => {
    expect(readinessFrom(true, true)).toEqual({ problem: 'none', ready: true });
  });

  // Services are checked first on purpose: with the device toggle off, a
  // permission prompt is answerable but useless — the user would grant access
  // and still get no location, with nothing explaining why.
  it('reports services being off ahead of permission', () => {
    expect(readinessFrom(false, false)).toEqual({ problem: 'servicesOff', ready: false });
    expect(readinessFrom(false, true)).toEqual({ problem: 'servicesOff', ready: false });
  });

  it('reports a denied permission once services are on', () => {
    expect(readinessFrom(true, false)).toEqual({ problem: 'permissionDenied', ready: false });
  });
});

describe('describeProblem', () => {
  // The two problems need different fixes, and conflating them is why apps so
  // often send people to the wrong settings screen.
  it('fixes services in-app, but sends a denied permission to settings', () => {
    expect(describeProblem('servicesOff').action).toBe('enableServices');
    expect(describeProblem('permissionDenied').action).toBe('openAppSettings');
  });

  it('gives each problem its own wording', () => {
    const services = describeProblem('servicesOff');
    const permission = describeProblem('permissionDenied');
    expect(services.title).not.toBe(permission.title);
    expect(services.actionLabel).not.toBe(permission.actionLabel);
  });

  it('says why location is needed, not merely that it is required', () => {
    for (const problem of ['servicesOff', 'permissionDenied'] as LocationProblem[]) {
      const copy = describeProblem(problem);
      expect(copy.message.toLowerCase()).toContain('emergency');
      expect(copy.message.length).toBeGreaterThan(60);
    }
  });

  it('promises no background tracking where it mentions access', () => {
    expect(describeProblem('permissionDenied').message).toContain('never tracked in the background');
  });

  it('says nothing when there is no problem', () => {
    const copy = describeProblem('none');
    expect(copy.action).toBe('none');
    expect(copy.title).toBe('');
  });
});
