import { sendWithSimFallback, type FallbackSim } from '@/features/notifications/smsFallback';

const SIMS: FallbackSim[] = [
  { id: 1, displayName: 'Jio' },
  { id: 2, displayName: 'Airtel' },
];

/**
 * A fake sender: `works(contact, sim)` decides whether a send succeeds.
 * `sim` is undefined for the default-SIM attempt.
 */
function fakeSend(
  works: (contactId: string, sim: number | undefined) => boolean,
  failure = 'RIL modem error'
) {
  const calls: [string, number | undefined][] = [];
  const send = async (contactId: string, sim?: number) => {
    calls.push([contactId, sim]);
    if (!works(contactId, sim)) throw new Error(failure);
  };
  return { send, calls };
}

const sims = async () => SIMS;

describe('sendWithSimFallback', () => {
  it('sends everyone on the default SIM and never lists SIMs when that works', async () => {
    const listSims = jest.fn(sims);
    const { send } = fakeSend(() => true);
    const result = await sendWithSimFallback(['a', 'b'], send, listSims);
    expect(result.sentContactIds).toEqual(['a', 'b']);
    expect(result.failed).toEqual([]);
    expect(listSims).not.toHaveBeenCalled();
  });

  // The reported case: the default SIM's modem refuses, the second SIM works.
  it('reaches a contact on the second SIM after a modem error on the first', async () => {
    const { send, calls } = fakeSend((_, sim) => sim === 2);
    const result = await sendWithSimFallback(['a'], send, sims);
    expect(result.sentContactIds).toEqual(['a']);
    expect(result.sentViaSim).toEqual({ a: 2 });
    expect(calls).toEqual([
      ['a', undefined],
      ['a', 1],
      ['a', 2],
    ]);
  });

  it('stops trying SIMs once a contact is reached', async () => {
    const { send, calls } = fakeSend((_, sim) => sim === 1);
    await sendWithSimFallback(['a'], send, sims);
    expect(calls.map(([, sim]) => sim)).toEqual([undefined, 1]);
  });

  it('retries only the contacts that failed, not everyone', async () => {
    const { send, calls } = fakeSend((id, sim) => id === 'a' || sim === 1);
    const result = await sendWithSimFallback(['a', 'b'], send, sims);
    expect(result.sentContactIds.sort()).toEqual(['a', 'b']);
    expect(calls.filter(([id]) => id === 'a')).toHaveLength(1);
  });

  it('reports a contact as failed only after every SIM was tried', async () => {
    const { send, calls } = fakeSend(() => false);
    const result = await sendWithSimFallback(['a'], send, sims);
    expect(result.sentContactIds).toEqual([]);
    expect(result.failed).toEqual([{ contactId: 'a', reason: 'RIL modem error' }]);
    expect(calls).toHaveLength(1 + SIMS.length);
  });

  it('does not retry a failure no SIM can fix', async () => {
    const listSims = jest.fn(sims);
    const { send, calls } = fakeSend(() => false, 'Invalid arguments provided');
    const result = await sendWithSimFallback(['a'], send, listSims);
    expect(calls).toHaveLength(1);
    expect(listSims).not.toHaveBeenCalled();
    expect(result.failed).toHaveLength(1);
  });

  it('copes with a phone whose SIMs cannot be listed', async () => {
    const { send } = fakeSend(() => false);
    const result = await sendWithSimFallback(['a'], send, async () => []);
    expect(result.failed).toHaveLength(1);
  });

  it('reports every failed attempt, naming the SIM', async () => {
    const onFailure = jest.fn();
    const { send } = fakeSend((_, sim) => sim === 2);
    await sendWithSimFallback(['a'], send, sims, onFailure);
    expect(onFailure.mock.calls.map(([, , sim]) => sim?.displayName ?? null)).toEqual([
      null,
      'Jio',
    ]);
  });
});
