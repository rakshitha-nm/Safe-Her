import {
  isNoOfflinePackError,
  languageAvailability,
  languagesNeedingAttention,
  localeListed,
  normaliseLocale,
  shouldRequireOnDevice,
} from '@/features/voice/languageAvailability';
import type { VoiceAvailability } from '@/features/voice/types';

function availability(over: Partial<VoiceAvailability> = {}): VoiceAvailability {
  return {
    recognitionAvailable: true,
    continuousSupported: true,
    onDeviceSupported: true,
    androidApiLevel: 34,
    supportedLocales: ['en-IN', 'hi-IN', 'kn-IN'],
    installedLocales: ['en-IN', 'hi-IN', 'kn-IN'],
    unavailableLanguages: [],
    noOfflinePack: [],
    blockedReason: null,
    ...over,
  };
}

describe('normaliseLocale', () => {
  it('treats underscores, case and spacing as the same tag', () => {
    expect(normaliseLocale(' kn_IN ')).toBe('kn-in');
    expect(normaliseLocale('KN-in')).toBe('kn-in');
  });
});

describe('localeListed', () => {
  it('matches however the device spells the tag', () => {
    expect(localeListed('kn-IN', ['kn_IN'])).toBe(true);
    expect(localeListed('kn-IN', ['kn-in'])).toBe(true);
    expect(localeListed('kn-IN', ['KN-IN'])).toBe(true);
  });

  it('accepts a bare language with no region', () => {
    expect(localeListed('kn-IN', ['kn'])).toBe(true);
  });

  it('does not match an unrelated language', () => {
    expect(localeListed('kn-IN', ['en-IN', 'hi-IN'])).toBe(false);
  });
});

describe('languageAvailability', () => {
  it('reports a language the device knows and has downloaded as ready', () => {
    const result = languageAvailability('kn-IN', availability());
    expect(result.status).toBe('ready');
    expect(result.message).toBeNull();
    expect(result.canDownload).toBe(false);
  });

  it('reports a language the recogniser does not list at all', () => {
    const result = languageAvailability(
      'kn-IN',
      availability({ supportedLocales: ['en-IN', 'hi-IN'], installedLocales: ['en-IN'] })
    );
    expect(result.status).toBe('unsupported');
    expect(result.message).toContain('Kannada');
    expect(result.canDownload).toBe(true);
  });

  it('reports a supported language whose offline pack is missing', () => {
    const result = languageAvailability(
      'kn-IN',
      availability({ installedLocales: ['en-IN', 'hi-IN'] })
    );
    expect(result.status).toBe('needsDownload');
    expect(result.message).toContain('Kannada');
  });

  // The two "we do not know" cases must never produce a warning: telling
  // someone their language is broken when it is not is its own failure.
  it('claims nothing before a probe has returned', () => {
    expect(languageAvailability('kn-IN', null).status).toBe('unknown');
  });

  it('claims nothing when the device would not list its locales', () => {
    const result = languageAvailability(
      'kn-IN',
      availability({ supportedLocales: [], installedLocales: [] })
    );
    expect(result.status).toBe('unknown');
    expect(result.message).toBeNull();
  });

  it('treats an empty installed list as unknown rather than missing', () => {
    // Most devices never populate installedLocales. Reading that as "nothing is
    // installed" would put a warning under every language on every phone.
    const result = languageAvailability('kn-IN', availability({ installedLocales: [] }));
    expect(result.status).toBe('ready');
  });

  it('does not offer an in-app download below Android 13', () => {
    const result = languageAvailability(
      'kn-IN',
      availability({ androidApiLevel: 31, supportedLocales: ['en-IN'] })
    );
    expect(result.status).toBe('unsupported');
    expect(result.canDownload).toBe(false);
  });
});

describe('languagesNeedingAttention', () => {
  it('lists only the chosen languages that need something done', () => {
    const result = languagesNeedingAttention(
      ['en-IN', 'hi-IN', 'kn-IN'],
      availability({ supportedLocales: ['en-IN', 'hi-IN'], installedLocales: ['en-IN'] })
    );
    expect(result.map((r) => r.language)).toEqual(['hi-IN', 'kn-IN']);
    expect(result.map((r) => r.status)).toEqual(['needsDownload', 'unsupported']);
  });

  it('is empty when everything is ready', () => {
    expect(languagesNeedingAttention(['en-IN', 'kn-IN'], availability())).toEqual([]);
  });

  it('is empty when nothing is known, rather than warning about everything', () => {
    expect(languagesNeedingAttention(['en-IN', 'kn-IN'], null)).toEqual([]);
  });
});

describe('a language with no offline pack (error 12)', () => {
  // The reported case: the kn-IN download failed with error 12.
  it('recognises the error Android reported', () => {
    expect(
      isNoOfflinePackError(new Error('Failed to download offline model download with error: 12'))
    ).toBe(true);
    expect(isNoOfflinePackError(new Error('language-not-supported'))).toBe(true);
  });

  it('does not treat other download failures as permanent', () => {
    expect(
      isNoOfflinePackError(new Error('Failed to download offline model download with error: 2'))
    ).toBe(false);
    expect(isNoOfflinePackError(new Error('network timeout'))).toBe(false);
  });

  it('reports the language as online-only and stops offering the download', () => {
    const device = availability({ installedLocales: ['en-IN'], noOfflinePack: ['kn-IN'] });
    const result = languageAvailability('kn-IN', device);
    expect(result.status).toBe('onlineOnly');
    expect(result.canDownload).toBe(false);
    expect(result.message).toMatch(/mobile data or Wi-Fi/);
    expect(languagesNeedingAttention(['kn-IN'], device)).toHaveLength(1);
  });
});

describe('shouldRequireOnDevice', () => {
  const device = availability({ installedLocales: ['en-IN'] });

  it('forces on-device only for a language whose pack is installed', () => {
    expect(shouldRequireOnDevice('en-IN', device, true)).toBe(true);
    // Forcing it for Kannada here would make every Kannada session fail.
    expect(shouldRequireOnDevice('kn-IN', device, true)).toBe(false);
  });

  it('never forces a language known to have no offline pack', () => {
    const marked = availability({ noOfflinePack: ['kn-IN'] });
    expect(shouldRequireOnDevice('kn-IN', marked, true)).toBe(false);
  });

  it('respects preferOnDevice being off and devices without on-device support', () => {
    expect(shouldRequireOnDevice('en-IN', device, false)).toBe(false);
    expect(shouldRequireOnDevice('en-IN', { ...device, onDeviceSupported: false }, true)).toBe(false);
    expect(shouldRequireOnDevice('en-IN', null, true)).toBe(false);
  });
});
