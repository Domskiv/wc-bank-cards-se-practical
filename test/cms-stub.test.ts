import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCmsStub, randomBehavior, type CmsBehavior } from '../src/cms/cms-stub.ts';
import type { CardStatus } from '../src/domain/card.ts';

const REF = 'CMS-REF-1';
const CONTROLS = { online: true, overseas: true, atm: true, perTransactionLimit: 5_000 };

function stubWith(behavior: Partial<CmsBehavior> = {}, status: CardStatus = 'ACTIVE') {
  return createCmsStub([{ cmsRef: REF, status, controls: CONTROLS }], {
    latencyMs: () => 0,
    applyDelayMs: () => 60_000,
    fault: () => 'NONE',
    ...behavior,
  });
}

/** Resolves the call without moving past the apply delay. */
async function finish<T>(call: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(0);
  return call;
}

describe('CMS stub', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports a change as PENDING and keeps the old status in force until it is applied', async () => {
    const cms = stubWith();
    expect(await finish(cms.setStatus(REF, 'LOCKED'))).toBe('PENDING');

    await vi.advanceTimersByTimeAsync(59_999);
    expect(await finish(cms.getCard(REF))).toMatchObject({
      status: 'ACTIVE',
      pending: { status: 'LOCKED' },
    });

    await vi.advanceTimersByTimeAsync(1);
    expect(await finish(cms.getCard(REF))).toMatchObject({ status: 'LOCKED', pending: {} });
    expect(await finish(cms.setStatus(REF, 'LOCKED'))).toBe('APPLIED');
  });

  it('does not restart the wait when the same change is sent again', async () => {
    const cms = stubWith();
    await finish(cms.setStatus(REF, 'LOCKED'));
    await vi.advanceTimersByTimeAsync(30_000);
    await finish(cms.setStatus(REF, 'LOCKED'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await finish(cms.getCard(REF))).status).toBe('LOCKED');
  });

  it('lets a newer change replace one that is still pending', async () => {
    const cms = stubWith();
    await finish(cms.setStatus(REF, 'LOCKED'));
    expect(await finish(cms.setStatus(REF, 'ACTIVE'))).toBe('PENDING');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await finish(cms.getCard(REF))).toMatchObject({ status: 'ACTIVE', pending: {} });
  });

  it('applies control changes separately from status changes', async () => {
    const cms = stubWith();
    await finish(cms.setStatus(REF, 'LOCKED'));
    await finish(cms.setControls(REF, { ...CONTROLS, online: false }));
    expect((await finish(cms.getCard(REF))).pending).toEqual({
      status: 'LOCKED',
      controls: { ...CONTROLS, online: false },
    });
  });

  it.each([
    ['REQUEST_LOST', {}],
    ['RESPONSE_LOST', { status: 'LOCKED' }],
  ] as const)('never answers on %s, leaving pending as %o', async (firstFault, pending) => {
    const faults = [firstFault, 'NONE'] as const;
    let call = 0;
    const cms = stubWith({ fault: () => faults[call++] ?? 'NONE' });

    const answered = vi.fn();
    void cms.setStatus(REF, 'LOCKED').then(answered, answered);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(answered).not.toHaveBeenCalled();
    expect((await finish(cms.getCard(REF))).pending).toEqual(pending);
  });

  it('refuses every change to a card the bank has blocked', async () => {
    const cms = stubWith({}, 'BLOCKED');
    const unlock = expect(cms.setStatus(REF, 'ACTIVE')).rejects.toThrow('blocked');
    const controls = expect(cms.setControls(REF, CONTROLS)).rejects.toThrow('blocked');
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([unlock, controls]);
  });
});

describe('random behavior from the brief', () => {
  it('takes 1-3 s, fails about 1 in 10 calls and applies within 60 s', () => {
    const behavior = randomBehavior({ timeoutRate: 0.1, maxApplySeconds: 60 });
    const samples = 20_000;
    let faults = 0;
    for (let i = 0; i < samples; i++) {
      expect(behavior.latencyMs()).toSatisfy((ms: number) => ms >= 1_000 && ms <= 3_000);
      expect(behavior.applyDelayMs()).toSatisfy((ms: number) => ms >= 0 && ms <= 60_000);
      if (behavior.fault() !== 'NONE') faults++;
    }
    // Ten standard deviations wide, so it does not fail by chance.
    expect(faults / samples).toBeGreaterThan(0.079);
    expect(faults / samples).toBeLessThan(0.121);
  });
});
