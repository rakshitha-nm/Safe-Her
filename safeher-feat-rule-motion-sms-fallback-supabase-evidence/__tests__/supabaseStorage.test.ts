jest.mock('@/services/firebase/app', () => ({ getFirebaseAuth: () => ({ currentUser: null }) }));

import { isAlreadyStored } from '@/services/supabase/storage';

describe('isAlreadyStored', () => {
  // A retried upload of a clip that already landed must count as success,
  // because the bucket deliberately refuses overwrites.
  it('recognises both ways Supabase reports an existing object', () => {
    expect(isAlreadyStored(409, '')).toBe(true);
    expect(isAlreadyStored(400, '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}')).toBe(true);
  });

  it('does not hide real failures', () => {
    expect(isAlreadyStored(400, '{"error":"invalid_mime_type"}')).toBe(false);
    expect(isAlreadyStored(403, 'new row violates row-level security policy')).toBe(false);
    expect(isAlreadyStored(200, '')).toBe(false);
  });
});
