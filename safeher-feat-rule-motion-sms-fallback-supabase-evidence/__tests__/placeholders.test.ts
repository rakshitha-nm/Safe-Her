import { isPlaceholder } from '@/services/firebase/placeholders';

describe('isPlaceholder', () => {
  it('treats missing and blank values as unfilled', () => {
    for (const value of [undefined, null, '', '   ', '\t']) {
      expect(isPlaceholder(value)).toBe(true);
    }
  });

  it('catches the placeholders shipped in .env.example', () => {
    expect(isPlaceholder('your-api-key')).toBe(true);
    expect(isPlaceholder('your-project.firebaseapp.com')).toBe(true);
  });

  // The generated .env uses TODO markers for the two values that require a Web
  // app registration. Missing these would produce an opaque Firebase error.
  it('catches TODO markers regardless of case', () => {
    expect(isPlaceholder('TODO-paste-webapp-apiKey')).toBe(true);
    expect(isPlaceholder('todo')).toBe(true);
    expect(isPlaceholder('ToDo-something')).toBe(true);
  });

  it('catches other common stand-ins', () => {
    expect(isPlaceholder('<your key here>')).toBe(true);
    expect(isPlaceholder('REPLACE_ME')).toBe(true);
    expect(isPlaceholder('xxxxxxxx')).toBe(true);
    expect(isPlaceholder('paste value here')).toBe(true);
  });

  it('accepts values that look like real Firebase config', () => {
    expect(isPlaceholder('AIzaSyDummyKeyForTestingPurposes1234567')).toBe(false);
    expect(isPlaceholder('safeher-3f2d2')).toBe(false);
    expect(isPlaceholder('safeher-3f2d2.firebaseapp.com')).toBe(false);
    expect(isPlaceholder('safeher-3f2d2.firebasestorage.app')).toBe(false);
    expect(isPlaceholder('644117886004')).toBe(false);
    expect(isPlaceholder('1:644117886004:web:abc123def456')).toBe(false);
  });

  // A real value must not be rejected just because a placeholder word appears
  // somewhere inside it — only a prefix counts.
  it('only matches at the start of the value', () => {
    expect(isPlaceholder('key-for-your-project')).toBe(false);
    expect(isPlaceholder('1:123:web:notodo')).toBe(false);
  });
});
