import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LIMIT_PESOS } from '../src/domain/card.ts';
import { CONTROLS, createTestApp } from './test-app.ts';

const NEW_CONTROLS = { online: false, overseas: true, atm: false, perTransactionLimit: 1_500 };

function put(payload: object, cardId = 'card-1') {
  return { method: 'PUT', url: `/cards/${cardId}/controls`, payload } as const;
}

describe('PUT /cards/:cardId/controls', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('keeps showing the old controls until the CMS has applied the new ones', async () => {
    const { request } = createTestApp();

    const accepted = await request(put(NEW_CONTROLS));
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toEqual({
      cardId: 'card-1',
      requested: { controls: NEW_CONTROLS },
      state: 'PENDING',
      message:
        'Your spending controls are being updated. This can take up to a minute, and the old ones apply until then.',
    });
    expect((await request({ url: '/cards/card-1' })).json()).toMatchObject({
      controls: CONTROLS,
      pendingChanges: { controls: NEW_CONTROLS },
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect((await request({ url: '/cards/card-1' })).json()).toMatchObject({
      controls: NEW_CONTROLS,
      pendingChanges: {},
    });
  });

  it('leaves a pending lock alone', async () => {
    const { request } = createTestApp();
    await request({ method: 'POST', url: '/cards/card-1/lock' });
    await request(put(NEW_CONTROLS));
    expect((await request({ url: '/cards/card-1' })).json()).toMatchObject({
      pendingChanges: { status: 'LOCKED', controls: NEW_CONTROLS },
    });
  });

  it('does not claim to know the outcome when the CMS never answers', async () => {
    const { request, faults, logs } = createTestApp();
    faults.push('RESPONSE_LOST', 'RESPONSE_LOST');
    const response = await request(put(NEW_CONTROLS));
    expect(response.statusCode).toBe(504);
    expect(response.json()).toMatchObject({ error: { code: 'CHANGE_UNCONFIRMED' } });
    // Support can still see what the customer asked for.
    expect(logs.join('')).toContain(JSON.stringify({ controls: NEW_CONTROLS }));
  });

  it.each([
    ['a missing field', { ...NEW_CONTROLS, atm: undefined }, 'atm'],
    ['an unknown field', { ...NEW_CONTROLS, status: 'ACTIVE' }, 'status'],
    ['a toggle sent as text', { ...NEW_CONTROLS, online: 'false' }, 'online'],
    [
      'a limit sent as text',
      { ...NEW_CONTROLS, perTransactionLimit: '1500' },
      'perTransactionLimit',
    ],
    ['centavos', { ...NEW_CONTROLS, perTransactionLimit: 1500.5 }, 'perTransactionLimit'],
    ['a zero limit', { ...NEW_CONTROLS, perTransactionLimit: 0 }, 'perTransactionLimit'],
    [
      'a limit over the maximum',
      { ...NEW_CONTROLS, perTransactionLimit: MAX_LIMIT_PESOS + 1 },
      'perTransactionLimit',
    ],
  ])('rejects %s, names the field and changes nothing', async (_case, payload, field) => {
    const { request, calls } = createTestApp();
    const response = await request(put(payload));
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'INVALID_REQUEST', details: [{ field }] },
    });
    expect(calls.setControls).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON and a missing body', async () => {
    const { request } = createTestApp();
    const url = '/cards/card-1/controls';
    const malformed = await request({
      method: 'PUT',
      url,
      payload: '{"online":',
      headers: { 'content-type': 'application/json' },
    });
    const missing = await request({ method: 'PUT', url });
    for (const response of [malformed, missing]) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'INVALID_REQUEST' } });
    }
  });

  it("refuses to change another customer's card or a blocked card", async () => {
    const { request } = createTestApp();
    expect((await request(put(NEW_CONTROLS, 'card-2'))).statusCode).toBe(404);
    expect((await request(put(NEW_CONTROLS, 'card-3'))).statusCode).toBe(409);
  });
});
