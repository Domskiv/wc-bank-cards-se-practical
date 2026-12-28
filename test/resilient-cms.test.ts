import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withTimeoutAndRetry } from '../src/cms/resilient-cms.ts';
import { CmsCardBlockedError, CmsTimeoutError, type CmsClient } from '../src/service/cms-client.ts';

const NEVER = new Promise<never>(() => {});

function cmsWhere(setStatus: CmsClient['setStatus']): CmsClient {
  return { setStatus, getCard: () => NEVER, setControls: () => NEVER };
}

describe('CMS timeout and retry', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('retries once with the same request when the first call gets no answer', async () => {
    // No random pause, so the test sees exactly when the timeout ends.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const setStatus = vi
      .fn<CmsClient['setStatus']>()
      .mockReturnValueOnce(NEVER)
      .mockResolvedValueOnce('PENDING');
    const result = withTimeoutAndRetry(cmsWhere(setStatus)).setStatus('ref', 'LOCKED');

    await vi.advanceTimersByTimeAsync(3_999);
    expect(setStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(setStatus).toHaveBeenCalledTimes(2);

    await expect(result).resolves.toBe('PENDING');
    expect(setStatus.mock.calls).toEqual([
      ['ref', 'LOCKED'],
      ['ref', 'LOCKED'],
    ]);
  });

  it('gives up after two attempts, within 9 seconds', async () => {
    const setStatus = vi.fn<CmsClient['setStatus']>().mockReturnValue(NEVER);
    const result = expect(
      withTimeoutAndRetry(cmsWhere(setStatus)).setStatus('ref', 'LOCKED'),
    ).rejects.toBeInstanceOf(CmsTimeoutError);
    await vi.advanceTimersByTimeAsync(9_000);
    await result;
    expect(setStatus).toHaveBeenCalledTimes(2);
  });

  it('does not retry when the CMS answered with a refusal', async () => {
    const setStatus = vi.fn<CmsClient['setStatus']>().mockRejectedValue(new CmsCardBlockedError());
    await expect(
      withTimeoutAndRetry(cmsWhere(setStatus)).setStatus('ref', 'ACTIVE'),
    ).rejects.toBeInstanceOf(CmsCardBlockedError);
    expect(setStatus).toHaveBeenCalledTimes(1);
  });
});
