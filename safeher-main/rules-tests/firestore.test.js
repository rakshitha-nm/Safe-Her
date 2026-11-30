const fs = require('fs');
const path = require('path');
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, deleteDoc, updateDoc, collection, addDoc } = require('firebase/firestore');

const OWNER = 'user-owner';
const OTHER = 'user-other';
const DAY_MS = 24 * 60 * 60 * 1000;

let testEnv;

function profile(overrides = {}) {
  return { uid: OWNER, name: 'Asha Rao', email: 'asha@example.com', phone: '+919876543210', ...overrides };
}

function contact(overrides = {}) {
  return {
    name: 'Meera Rao',
    phone: '+919812345678',
    email: null,
    relationship: 'Parent',
    isEmergencyContact: true,
    ...overrides,
  };
}

function emergencyEvent(overrides = {}) {
  return {
    userId: OWNER,
    createdAt: Date.now(),
    status: 'ACTIVE',
    triggerType: 'MANUAL_SOS',
    triggerReasons: [],
    ...overrides,
  };
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'safeher-rules-test',
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '..', 'firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const asOwner = () => testEnv.authenticatedContext(OWNER).firestore();
const asOther = () => testEnv.authenticatedContext(OTHER).firestore();
const asAnon = () => testEnv.unauthenticatedContext().firestore();

describe('users/{uid} profile', () => {
  it('lets the owner create and read their own profile', async () => {
    const db = asOwner();
    await assertSucceeds(setDoc(doc(db, 'users', OWNER), profile()));
    await assertSucceeds(getDoc(doc(db, 'users', OWNER)));
  });

  it('blocks another signed-in user from reading it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users', OWNER), profile());
    });
    await assertFails(getDoc(doc(asOther(), 'users', OWNER)));
  });

  it('blocks anonymous access entirely', async () => {
    await assertFails(getDoc(doc(asAnon(), 'users', OWNER)));
    await assertFails(setDoc(doc(asAnon(), 'users', OWNER), profile()));
  });

  // Without this check a client could write a profile claiming another identity.
  it('rejects a profile whose uid does not match the document', async () => {
    await assertFails(setDoc(doc(asOwner(), 'users', OWNER), profile({ uid: OTHER })));
  });

  it('rejects a profile with a too-short name', async () => {
    await assertFails(setDoc(doc(asOwner(), 'users', OWNER), profile({ name: 'A' })));
  });

  it('refuses profile deletion', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users', OWNER), profile());
    });
    await assertFails(deleteDoc(doc(asOwner(), 'users', OWNER)));
  });
});

describe('contacts', () => {
  it('lets the owner add a valid contact', async () => {
    await assertSucceeds(addDoc(collection(asOwner(), 'users', OWNER, 'contacts'), contact()));
  });

  it('blocks another user from reading or writing contacts', async () => {
    await assertFails(addDoc(collection(asOther(), 'users', OWNER, 'contacts'), contact()));
    await assertFails(getDoc(doc(asOther(), 'users', OWNER, 'contacts', 'c1')));
  });

  // The client normalises to E.164; the rules enforce it so a modified client
  // cannot store junk that later breaks the SMS composer.
  it('rejects phone numbers that are not E.164', async () => {
    const bad = ['9876543210', '+0987654321', 'not-a-number', '+91 98765 43210'];
    for (const phone of bad) {
      await assertFails(addDoc(collection(asOwner(), 'users', OWNER, 'contacts'), contact({ phone })));
    }
  });

  it('accepts a well-formed E.164 number', async () => {
    await assertSucceeds(
      addDoc(collection(asOwner(), 'users', OWNER, 'contacts'), contact({ phone: '+14155552671' }))
    );
  });

  it('rejects an over-long relationship', async () => {
    await assertFails(
      addDoc(collection(asOwner(), 'users', OWNER, 'contacts'), contact({ relationship: 'x'.repeat(41) }))
    );
  });
});

describe('settings', () => {
  it('lets the owner write valid settings', async () => {
    await assertSucceeds(
      setDoc(doc(asOwner(), 'users', OWNER, 'settings', 'preferences'), {
        motionDetectionEnabled: true,
        verificationSeconds: 20,
      })
    );
  });

  it('rejects a verification countdown outside the allowed range', async () => {
    for (const verificationSeconds of [5, 14, 61, 3600]) {
      await assertFails(
        setDoc(doc(asOwner(), 'users', OWNER, 'settings', 'preferences'), { verificationSeconds })
      );
    }
  });

  it('blocks another user', async () => {
    await assertFails(
      setDoc(doc(asOther(), 'users', OWNER, 'settings', 'preferences'), { verificationSeconds: 20 })
    );
  });
});

describe('emergencyEvents', () => {
  const eventRef = (db) => doc(db, 'users', OWNER, 'emergencyEvents', 'evt-1');

  async function seed(overrides = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(eventRef(ctx.firestore()), emergencyEvent(overrides));
    });
  }

  it('lets the owner create and read an event', async () => {
    await assertSucceeds(setDoc(eventRef(asOwner()), emergencyEvent()));
    await assertSucceeds(getDoc(eventRef(asOwner())));
  });

  it("blocks another user from reading another person's emergency", async () => {
    await seed();
    await assertFails(getDoc(eventRef(asOther())));
  });

  it('rejects an event claiming a different userId', async () => {
    await assertFails(setDoc(eventRef(asOwner()), emergencyEvent({ userId: OTHER })));
  });

  it('rejects an unknown status or trigger type', async () => {
    await assertFails(setDoc(eventRef(asOwner()), emergencyEvent({ status: 'PRETEND' })));
    await assertFails(setDoc(eventRef(asOwner()), emergencyEvent({ triggerType: 'PRETEND' })));
  });

  // An emergency record must stay faithful to what actually happened.
  it('refuses to let createdAt or triggerType be rewritten', async () => {
    await seed({ createdAt: 1000 });
    await assertFails(updateDoc(eventRef(asOwner()), { createdAt: 2000 }));
    await assertFails(updateDoc(eventRef(asOwner()), { triggerType: 'AUTOMATIC' }));
  });

  it('allows closing an event', async () => {
    await seed({ createdAt: 1000 });
    await assertSucceeds(
      updateDoc(eventRef(asOwner()), { status: 'RESOLVED', resolvedAt: Date.now() })
    );
  });

  describe('deletion delay', () => {
    it('refuses to delete an open event', async () => {
      await seed({ status: 'ACTIVE', resolvedAt: null });
      await assertFails(deleteDoc(eventRef(asOwner())));
    });

    it('refuses to delete an event closed less than 24 hours ago', async () => {
      await seed({ status: 'RESOLVED', resolvedAt: Date.now() - 60_000 });
      await assertFails(deleteDoc(eventRef(asOwner())));
    });

    it('allows deletion once 24 hours have passed', async () => {
      await seed({ status: 'RESOLVED', resolvedAt: Date.now() - DAY_MS - 60_000 });
      await assertSucceeds(deleteDoc(eventRef(asOwner())));
    });

    it('still blocks another user after the delay', async () => {
      await seed({ status: 'RESOLVED', resolvedAt: Date.now() - DAY_MS - 60_000 });
      await assertFails(deleteDoc(eventRef(asOther())));
    });
  });
});

/**
 * Chunks carry the flattened sample payload. The rules have to police a shape
 * the app cannot express as a nested array, and a rule that is subtly wrong here
 * rejects every upload with a permission error rather than a useful one.
 */
describe('users/{uid}/trainingSessions/{id}/chunks/{index}', () => {
  const WIDTH = 7;

  function chunk(count = 2, overrides = {}) {
    return {
      index: 0,
      count,
      width: WIDTH,
      values: Array.from({ length: count * WIDTH }, (_, i) => i * 0.5),
      ...overrides,
    };
  }

  const chunkRef = (db) => doc(db, 'users', OWNER, 'trainingSessions', 's1', 'chunks', '0');

  it('accepts a well-formed flat chunk from the owner', async () => {
    await assertSucceeds(setDoc(chunkRef(asOwner()), chunk()));
  });

  it('accepts a full-size chunk', async () => {
    await assertSucceeds(setDoc(chunkRef(asOwner()), chunk(1000)));
  });

  it('blocks another user and anonymous callers', async () => {
    await assertFails(setDoc(chunkRef(asOther()), chunk()));
    await assertFails(setDoc(chunkRef(asAnon()), chunk()));
  });

  // The cap is what stops one runaway recording filling the project quota.
  it('rejects more samples than a chunk may hold', async () => {
    await assertFails(setDoc(chunkRef(asOwner()), chunk(1001)));
  });

  // count and values are tied together so neither can be inflated on its own.
  it('rejects a count that does not match the payload', async () => {
    await assertFails(setDoc(chunkRef(asOwner()), chunk(2, { count: 500 })));
  });

  it('rejects a width other than the declared tuple size', async () => {
    await assertFails(setDoc(chunkRef(asOwner()), chunk(2, { width: 6 })));
  });

  it('rejects an empty chunk', async () => {
    await assertFails(setDoc(chunkRef(asOwner()), chunk(0)));
  });

  // The old nested-array shape must not sneak back in.
  it('rejects the legacy list-of-rows shape', async () => {
    await assertFails(
      setDoc(chunkRef(asOwner()), { index: 0, samples: [{ row: [1, 2, 3, 4, 5, 6, 7] }] })
    );
  });
});

describe('collections with no rules', () => {
  it('denies everything not explicitly allowed', async () => {
    await assertFails(setDoc(doc(asOwner(), 'alerts', 'a1'), { hello: 'world' }));
    await assertFails(getDoc(doc(asOwner(), 'guardianLinks', 'g1')));
    await assertFails(setDoc(doc(asOwner(), 'anything', 'x'), { a: 1 }));
  });
});
