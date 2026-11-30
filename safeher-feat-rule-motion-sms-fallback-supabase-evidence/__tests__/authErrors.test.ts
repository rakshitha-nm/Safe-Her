import { FALLBACK_MESSAGE, messageForCode } from '@/features/auth/errorMessages';

/** Mirrors describeAuthError's behaviour without needing the Firebase SDK. */
function describe_(code: string): string {
  return messageForCode(code) ?? `${FALLBACK_MESSAGE}\n\n(${code})`;
}

describe('auth error messages', () => {
  // Telling an attacker which emails are registered is worse than being vague.
  it('keeps sign-in failures indistinguishable from each other', () => {
    const wrongPassword = describe_(('auth/wrong-password'));
    const noSuchUser = describe_(('auth/user-not-found'));
    const badCredential = describe_(('auth/invalid-credential'));
    expect(wrongPassword).toBe(noSuchUser);
    expect(noSuchUser).toBe(badCredential);
    expect(wrongPassword).toBe('Incorrect email or password.');
  });

  // Setup failures are developer errors — being vague there wastes hours.
  it('names the exact console step for a project that has no Auth enabled', () => {
    const message = describe_(('auth/configuration-not-found'));
    expect(message).toContain('Authentication');
    expect(message).toContain('Email/Password');
  });

  it('distinguishes Auth-never-enabled from provider-disabled', () => {
    const notFound = describe_(('auth/configuration-not-found'));
    const notAllowed = describe_(('auth/operation-not-allowed'));
    expect(notFound).not.toBe(notAllowed);
  });

  it('tells the developer to restart when the API key is wrong', () => {
    const message = describe_(('auth/invalid-api-key'));
    expect(message).toContain('EXPO_PUBLIC_FIREBASE_API_KEY');
    expect(message).toContain('--clear');
  });

  it('points at rule deployment when Firestore denies a write', () => {
    expect(describe_(('permission-denied'))).toContain('firebase deploy');
  });

  // The bug this test exists for: an unmapped code used to show a bare
  // "Something went wrong" with nothing logged, which is undebuggable.
  it('surfaces the raw code when it has no mapping', () => {
    const message = describe_(('auth/some-brand-new-code'));
    expect(message).toContain('auth/some-brand-new-code');
  });

  it('returns null for an unmapped code so the caller can log it', () => {
    expect(messageForCode('auth/brand-new')).toBeNull();
    expect(messageForCode('totally-unknown')).toBeNull();
  });

  it('matches a code with or without the auth/ prefix', () => {
    expect(messageForCode('permission-denied')).toContain('firebase deploy');
    expect(messageForCode('auth/permission-denied')).toContain('firebase deploy');
  });
});
