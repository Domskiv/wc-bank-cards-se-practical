import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTROLS, createTestApp } from './test-app.ts';

describe('GET /cards/:cardId', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('shows the status and controls in force', async () => {
    const { request } = createTestApp();
    const response = await request({ url: '/cards/card-1' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      cardId: 'card-1',
      status: 'ACTIVE',
      controls: CONTROLS,
      pendingChanges: {},
    });
  });

  it('recovers when the first CMS call gets no answer', async () => {
    const { request, faults } = createTestApp();
    faults.push('RESPONSE_LOST');
    expect((await request({ url: '/cards/card-1' })).statusCode).toBe(200);
  });

  it('admits it cannot read the card instead of guessing', async () => {
    const { request, faults } = createTestApp();
    faults.push('RESPONSE_LOST', 'RESPONSE_LOST');
    const response = await request({ url: '/cards/card-1' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: {
        code: 'CARD_UNAVAILABLE',
        message: "We can't show your card's status right now. Please try again in a moment.",
        requestId: expect.any(String) as string,
      },
    });
  });
});

describe('access', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it("answers the same for another customer's card as for one that does not exist", async () => {
    const { request, calls } = createTestApp();
    const others = await request({ url: '/cards/card-2' });
    const missing = await request({ url: '/cards/no-such-card' });

    expect(others.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    const withoutId = (body: { error: object }) => ({ ...body.error, requestId: undefined });
    expect(withoutId(others.json())).toEqual(withoutId(missing.json()));
    expect(calls.getCard).not.toHaveBeenCalled();
  });

  it('rejects a request without a customer ID', async () => {
    const { request } = createTestApp();
    const response = await request({ url: '/cards/card-1' }, null);
    expect(response.statusCode).toBe(401);
  });

  it('keeps the CMS reference out of responses and logs, on success and failure', async () => {
    const { request, faults, logs } = createTestApp();
    const ok = await request({ url: '/cards/card-1' });
    faults.push('REQUEST_LOST', 'REQUEST_LOST');
    const failed = await request({ url: '/cards/card-1' });

    expect(failed.statusCode).toBe(503);
    expect(ok.body + failed.body).not.toContain('CMS-SECRET');
    expect(logs.join('')).toContain('CARD_UNAVAILABLE');
    expect(logs.join('')).not.toContain('CMS-SECRET');
  });
});
