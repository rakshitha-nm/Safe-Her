import { isRemotePath, remoteEvidencePath } from '@/features/evidence/evidencePaths';

describe('isRemotePath', () => {
  // Evidence lives on the device by default, because Cloud Storage for Firebase
  // needs the Blaze billing plan. Both kinds of path must be told apart so a
  // clip can be played and deleted wherever it actually is.
  it('treats file URIs as local', () => {
    expect(isRemotePath('file:///data/user/0/app/files/evidence/e1/audio-1.m4a')).toBe(false);
    expect(isRemotePath('file:///var/mobile/Containers/Data/audio.m4a')).toBe(false);
  });

  it('treats bucket-relative paths as remote', () => {
    expect(isRemotePath('evidence/user-1/evt-1/audio-1.m4a')).toBe(true);
  });
});

describe('remoteEvidencePath', () => {
  it('scopes every clip under its owner and event', () => {
    const path = remoteEvidencePath('user-1', 'evt-1', 'audio-99.m4a');
    expect(path).toBe('evidence/user-1/evt-1/audio-99.m4a');
    // The rules match evidence/{userId}/{eventId}/{file}; this shape is what
    // makes them able to restrict a clip to its owner.
    expect(path.split('/')).toHaveLength(4);
  });

  it('produces a path the remote check agrees with', () => {
    expect(isRemotePath(remoteEvidencePath('u', 'e', 'a.m4a'))).toBe(true);
  });
});
