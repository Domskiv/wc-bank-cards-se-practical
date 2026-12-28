import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTROLS, createTestApp } from './test-app.ts';

const lock = { method: 'POST', url: '/cards/card-1/lock' } as const;
const unlock = { method: 'POST', url: '/cards/card-1/unlock' } as const;
const view = { url: '/cards/card-1' } as const;

describe('lock and unlock', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('says a lock is pending, not done, until the CMS has applied it', async () => {
    const { request } = createTestApp();

    const accepted = await request(lock);
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toEqual({
      cardId: 'card-1',
      requested: { status: 'LOCKED' },
      state: 'PENDING',
      message:
        'Your card is being locked. This can take up to a minute, and the card may still work until then.',
    });
    expect((await request(view)).json()).toMatchObject({
      status: 'ACTIVE',
      pendingChanges: { status: 'LOCKED' },
    });

    await vi.advanceTimersByTimeAsync(60_000);
    expect((await request(view)).json()).toMatchObject({ status: 'LOCKED', pendingChanges: {} });
  });

  it('says so when the card is already locked, and can unlock it again', async () => {
    const { request } = createTestApp();
    await request(lock);
    await vi.advanceTimersByTimeAsync(60_000);

    const again = await request(lock);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ state: 'APPLIED', message: 'Your card is locked.' });

    const unlocked = await request(unlock);
    expect(unlocked.statusCode).toBe(202);
    expect(unlocked.json()).toMatchObject({
      requested: { status: 'ACTIVE' },
      state: 'PENDING',
      message:
        'Your card is being unlocked. This can take up to a minute, and payments may be declined until then.',
    });
    expect((await request(view)).json()).toMatchObject({ status: 'LOCKED' });
  });

  it.each(['application/json', 'application/x-www-form-urlencoded'])(
    'locks the card even if the client adds a %s header with no body',
    async (contentType) => {
      const { request } = createTestApp();
      const response = await request({ ...lock, headers: { 'content-type': contentType } });
      expect(response.statusCode).toBe(202);
    },
  );

  it('recovers when the CMS accepted the lock but its answer was lost', async () => {
    const { request, faults, calls } = createTestApp();
    faults.push('RESPONSE_LOST');
    expect((await request(lock)).statusCode).toBe(202);
    expect(calls.setStatus).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the CMS accepted it but never answered', 'RESPONSE_LOST', { status: 'LOCKED' }],
    ['the CMS never received it', 'REQUEST_LOST', {}],
  ] as const)('never claims to know the outcome when %s', async (_case, fault, pendingChanges) => {
    const { request, faults } = createTestApp();
    faults.push(fault, fault);

    const response = await request(lock);
    expect(response.statusCode).toBe(504);
    const { error } = response.json<{ error: { code: string; message: string } }>();
    expect(error.code).toBe('CHANGE_UNCONFIRMED');
    expect(error.message).toBe(
      "We couldn't confirm your change. It may or may not have gone through, so please check your card before relying on it.",
    );
    // Viewing the card is how the customer finds out what really happened.
    expect((await request(view)).json()).toMatchObject({ status: 'ACTIVE', pendingChanges });
  });

  it('does not let the retry of an older unlock undo a newer lock', async () => {
    const { send, faults, request } = createTestApp();
    faults.push('REQUEST_LOST');

    const olderUnlock = send(unlock);
    await vi.advanceTimersByTimeAsync(500);
    const newerLock = send(lock);
    await vi.advanceTimersByTimeAsync(10_000);

    expect((await olderUnlock).statusCode).toBe(200);
    expect((await newerLock).statusCode).toBe(202);
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await request(view)).json()).toMatchObject({ status: 'LOCKED' });
  });

  it('does not make a lock wait behind a slow spending controls change', async () => {
    const { send, faults, calls } = createTestApp();
    faults.push('REQUEST_LOST');

    const slowControls = send({
      method: 'PUT',
      url: '/cards/card-1/controls',
      payload: { ...CONTROLS, online: false, basedOn: CONTROLS },
    });
    await vi.waitFor(() => expect(calls.getCard).toHaveBeenCalledTimes(1));
    const urgentLock = send(lock);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls.setStatus).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect((await urgentLock).statusCode).toBe(202);
    expect((await slowControls).statusCode).toBe(202);
  });

  it('still handles the next change after an earlier one failed', async () => {
    const { request, faults } = createTestApp();
    faults.push('REQUEST_LOST', 'REQUEST_LOST');
    expect((await request(unlock)).statusCode).toBe(504);
    expect((await request(lock)).statusCode).toBe(202);
  });

  it('does not let a customer unlock a card the bank has blocked', async () => {
    const { request } = createTestApp();
    const response = await request({ method: 'POST', url: '/cards/card-3/unlock' });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'CARD_BLOCKED' } });
    expect((await request({ url: '/cards/card-3' })).json()).toMatchObject({ status: 'BLOCKED' });
  });

  it("never sends a change for another customer's card to the CMS", async () => {
    const { request, calls } = createTestApp();
    for (const action of ['lock', 'unlock']) {
      const response = await request({ method: 'POST', url: `/cards/card-2/${action}` });
      expect(response.statusCode).toBe(404);
    }
    expect(calls.setStatus).not.toHaveBeenCalled();
  });
});
