import { Writable } from 'node:stream';
import type { InjectOptions } from 'fastify';
import { vi } from 'vitest';
import { createCmsStub, type CmsFault } from '../src/cms/cms-stub.ts';
import { withTimeoutAndRetry } from '../src/cms/resilient-cms.ts';
import { buildApp } from '../src/http/app.ts';
import { createCardDirectory } from '../src/service/card-directory.ts';
import { createCardService } from '../src/service/card-service.ts';

export const CONTROLS = { online: true, overseas: false, atm: true, perTransactionLimit: 5_000 };
export const OWNER = 'cust-1';

/**
 * The real app and the real stub on a fake clock. Only chance is scripted: calls take 1 second,
 * changes take 60 seconds to apply, and `faults` lists what goes wrong with each CMS call in turn.
 */
export function createTestApp() {
  const faults: CmsFault[] = [];
  const logs: string[] = [];
  const cms = createCmsStub(
    [
      { cmsRef: 'CMS-SECRET-1', status: 'ACTIVE', controls: CONTROLS },
      { cmsRef: 'CMS-SECRET-2', status: 'ACTIVE', controls: CONTROLS },
      { cmsRef: 'CMS-SECRET-3', status: 'BLOCKED', controls: CONTROLS },
    ],
    { latencyMs: () => 1_000, applyDelayMs: () => 60_000, fault: () => faults.shift() ?? 'NONE' },
  );
  const calls = {
    getCard: vi.spyOn(cms, 'getCard'),
    setStatus: vi.spyOn(cms, 'setStatus'),
    setControls: vi.spyOn(cms, 'setControls'),
  };
  const directory = createCardDirectory([
    { cardId: 'card-1', customerId: OWNER, cmsRef: 'CMS-SECRET-1' },
    { cardId: 'card-2', customerId: 'cust-2', cmsRef: 'CMS-SECRET-2' },
    { cardId: 'card-3', customerId: OWNER, cmsRef: 'CMS-SECRET-3' },
  ]);
  const logStream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      logs.push(chunk.toString());
      done();
    },
  });
  const app = buildApp(createCardService(directory, withTimeoutAndRetry(cms)), {
    level: 'info',
    stream: logStream,
  });

  function send(options: InjectOptions, customerId: string | null = OWNER) {
    return app.inject({
      ...options,
      headers: { ...(customerId && { 'x-customer-id': customerId }), ...options.headers },
    });
  }

  /** Sends a request and moves the clock only as far as needed to get the answer. */
  async function request(options: InjectOptions, customerId: string | null = OWNER) {
    let done = false;
    const response = send(options, customerId).finally(() => (done = true));
    while (!done) await vi.advanceTimersByTimeAsync(100);
    return response;
  }

  return { app, send, request, faults, logs, calls };
}
