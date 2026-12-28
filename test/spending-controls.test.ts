import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LIMIT_PESOS } from '../src/domain/card.ts';
import { CONTROLS, createTestApp } from './test-app.ts';

const NEW_CONTROLS = { online: false, overseas: true, atm: false, perTransactionLimit: 1_500 };

/** `basedOn` is what the customer's screen showed when they made the change. */
function put(controls: object, { cardId = 'card-1', basedOn = CONTROLS } = {}) {
  const payload = { ...controls, basedOn };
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
    faults.push('NONE', 'RESPONSE_LOST', 'RESPONSE_LOST');
    const response = await request(put(NEW_CONTROLS));
    expect(response.statusCode).toBe(504);
    expect(response.json()).toMatchObject({ error: { code: 'CHANGE_UNCONFIRMED' } });
    // Support can still see what the customer asked for.
    expect(logs.join('')).toContain(JSON.stringify({ controls: NEW_CONTROLS }));
  });

  it('refuses a change made from an old screen instead of undoing an earlier change', async () => {
    const { request, calls } = createTestApp();
    const onlineOff = { ...CONTROLS, online: false };
    await request(put(onlineOff));

    // This screen still shows online payments as on, so saving it would switch them back on.
    const fromOldScreen = { ...CONTROLS, atm: false };
    for (const wait of [0, 60_000]) {
      await vi.advanceTimersByTimeAsync(wait);
      const refused = await request(put(fromOldScreen));
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toMatchObject({
        error: {
          code: 'CONTROLS_CHANGED',
          message:
            'Your spending controls have changed since you opened them. Nothing was changed just now, so please check them and try again.',
        },
      });
    }
    expect(calls.setControls).toHaveBeenCalledTimes(1);

    const bothOff = { ...onlineOff, atm: false };
    expect((await request(put(bothOff, { basedOn: onlineOff }))).statusCode).toBe(202);
  });

  it('accepts only one of two changes sent at the same time from the same screen', async () => {
    const { request, calls } = createTestApp();
    const responses = await Promise.all([
      request(put({ ...CONTROLS, online: false })),
      request(put({ ...CONTROLS, atm: false })),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([202, 409]);
    expect(calls.setControls).toHaveBeenCalledTimes(1);
  });

  it('lets a customer repeat a change that was accepted without an answer', async () => {
    const { request, faults } = createTestApp();
    faults.push('NONE', 'RESPONSE_LOST', 'RESPONSE_LOST');
    expect((await request(put(NEW_CONTROLS))).statusCode).toBe(504);
    expect((await request(put(NEW_CONTROLS))).statusCode).toBe(202);
  });

  it('sends nothing, and says so, when the current controls cannot be read', async () => {
    const { request, faults, calls } = createTestApp();
    faults.push('REQUEST_LOST', 'REQUEST_LOST');
    const response = await request(put(NEW_CONTROLS));
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: 'CHANGE_NOT_SENT',
        message:
          "We couldn't check your current spending controls, so nothing was changed. Please try again in a moment.",
      },
    });
    expect(calls.setControls).not.toHaveBeenCalled();
  });

  it('says so when the controls are already set that way', async () => {
    const { request } = createTestApp();
    const response = await request(put(CONTROLS));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      state: 'APPLIED',
      message: 'Your spending controls are up to date.',
    });
  });

  it('requires the controls the change is based on, but does not judge a limit set by the bank', async () => {
    const { request, calls } = createTestApp();
    const missing = await request({ ...put(NEW_CONTROLS), payload: NEW_CONTROLS });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ error: { details: [{ field: 'basedOn' }] } });
    expect(calls.getCard).not.toHaveBeenCalled();

    const aboveOurMaximum = { ...CONTROLS, perTransactionLimit: MAX_LIMIT_PESOS + 1 };
    const response = await request(put(NEW_CONTROLS, { basedOn: aboveOurMaximum }));
    expect(response.json()).toMatchObject({ error: { code: 'CONTROLS_CHANGED' } });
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
    expect((await request(put(NEW_CONTROLS, { cardId: 'card-2' }))).statusCode).toBe(404);
    const blocked = await request(put(NEW_CONTROLS, { cardId: 'card-3' }));
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ error: { code: 'CARD_BLOCKED' } });
  });
});
