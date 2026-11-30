import {
  clipIdentity,
  isRemotePath,
  isSupabasePath,
  remoteEvidencePath,
  replaceEvidencePath,
  supabaseEvidencePath,
  supabaseObjectKey,
} from '@/features/evidence/evidencePaths';

const LOCAL = 'file:///data/user/0/app/files/evidence/evt-1/audio-1.m4a';

describe('isRemotePath', () => {
  it('treats file URIs as local', () => {
    expect(isRemotePath(LOCAL)).toBe(false);
    expect(isRemotePath('file:///var/mobile/Containers/Data/audio.m4a')).toBe(false);
  });

  it('treats Supabase and legacy bucket paths as remote', () => {
    expect(isRemotePath('evidence/user-1/evt-1/audio-1.m4a')).toBe(true);
    expect(isRemotePath(supabaseEvidencePath('u', 'e', 'a.m4a'))).toBe(true);
  });
});

describe('supabaseEvidencePath', () => {
  // The storage policies compare the first folder of the key with the caller's
  // Firebase uid. Any other layout would lock the owner out or let others in.
  it('puts the owner uid first in the object key', () => {
    const path = supabaseEvidencePath('user-1', 'evt-1', 'audio-99.m4a');
    expect(isSupabasePath(path)).toBe(true);
    expect(supabaseObjectKey(path)).toBe('user-1/evt-1/audio-99.m4a');
    expect(supabaseObjectKey(path).split('/')[0]).toBe('user-1');
  });

  it('is not mistaken for a legacy Firebase path', () => {
    expect(isSupabasePath(remoteEvidencePath('u', 'e', 'a.m4a'))).toBe(false);
  });
});

describe('clipIdentity', () => {
  // Finds the local cached copy of an uploaded clip.
  it('reads the event and filename from every path kind', () => {
    const expected = { eventId: 'evt-1', filename: 'audio-1.m4a' };
    expect(clipIdentity(LOCAL)).toEqual(expected);
    expect(clipIdentity(supabaseEvidencePath('u', 'evt-1', 'audio-1.m4a'))).toEqual(expected);
    expect(clipIdentity(remoteEvidencePath('u', 'evt-1', 'audio-1.m4a'))).toEqual(expected);
  });

  it('returns null for something that is not a clip path', () => {
    expect(clipIdentity('audio.m4a')).toBeNull();
  });
});

describe('replaceEvidencePath', () => {
  const remote = supabaseEvidencePath('u', 'evt-1', 'audio-1.m4a');

  it('swaps the uploaded clip in place, keeping the order', () => {
    expect(replaceEvidencePath(['file:///a', LOCAL, 'file:///b'], LOCAL, remote)).toEqual([
      'file:///a',
      remote,
      'file:///b',
    ]);
  });

  // Two overlapping backups must not leave the same clip listed twice.
  it('never lists one clip twice', () => {
    expect(replaceEvidencePath([LOCAL, remote], LOCAL, remote)).toEqual([remote]);
  });

  it('leaves the list alone when the clip is not on it', () => {
    expect(replaceEvidencePath(['file:///a'], LOCAL, remote)).toEqual(['file:///a']);
  });
});
