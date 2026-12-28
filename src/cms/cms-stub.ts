import { isDeepStrictEqual } from 'node:util';
import type {
  CardSnapshot,
  CardStatus,
  ChangeState,
  CustomerCardStatus,
  SpendingControls,
} from '../domain/card.ts';
import { CmsCardBlockedError, type CmsClient } from '../service/cms-client.ts';

/**
 * REQUEST_LOST: the CMS never received the call, so nothing changed.
 * RESPONSE_LOST: the CMS acted on the call, but the answer never came back.
 * The caller cannot tell them apart, which is why a timeout must not be reported as a failure.
 */
export type CmsFault = 'NONE' | 'REQUEST_LOST' | 'RESPONSE_LOST';

/** Called once per request, so tests can script exactly what goes wrong. */
export interface CmsBehavior {
  latencyMs(): number;
  applyDelayMs(): number;
  fault(): CmsFault;
}

export interface CmsCard {
  cmsRef: string;
  status: CardStatus;
  controls: SpendingControls;
}

interface Setting<T> {
  current: T;
  pending?: { value: T; appliesAt: number };
}

interface CardRecord {
  status: Setting<CardStatus>;
  controls: Setting<SpendingControls>;
}

export function randomBehavior(options: {
  timeoutRate: number;
  maxApplySeconds: number;
}): CmsBehavior {
  return {
    latencyMs: () => 1_000 + Math.random() * 2_000,
    applyDelayMs: () => Math.random() * options.maxApplySeconds * 1_000,
    fault: () => {
      if (Math.random() >= options.timeoutRate) return 'NONE';
      return Math.random() < 0.5 ? 'REQUEST_LOST' : 'RESPONSE_LOST';
    },
  };
}

/** In-memory stand-in for the bank's CMS, following Appendix D of the brief. */
export function createCmsStub(cards: CmsCard[], behavior: CmsBehavior): CmsClient {
  const records = new Map<string, CardRecord>(
    cards.map(({ cmsRef, status, controls }) => [
      cmsRef,
      { status: { current: status }, controls: { current: controls } },
    ]),
  );

  async function respond<T>(cmsRef: string, handle: (card: CardRecord) => T): Promise<T> {
    const fault = behavior.fault();
    await sleep(behavior.latencyMs());
    if (fault === 'REQUEST_LOST') return noResponse();

    const card = records.get(cmsRef);
    if (!card) throw new Error('CMS does not know this card reference');
    applyIfDue(card.status);
    applyIfDue(card.controls);
    const answer = handle(card);

    return fault === 'RESPONSE_LOST' ? noResponse() : answer;
  }

  function change<T>(card: CardRecord, setting: Setting<T>, value: T): ChangeState {
    if (card.status.current === 'BLOCKED') throw new CmsCardBlockedError();
    if (setting.pending) {
      // Repeating a pending change must not restart its wait, or retries would delay a lock.
      if (isDeepStrictEqual(setting.pending.value, value)) return 'PENDING';
    } else if (isDeepStrictEqual(setting.current, value)) {
      return 'APPLIED';
    }
    setting.pending = { value, appliesAt: Date.now() + behavior.applyDelayMs() };
    return 'PENDING';
  }

  return {
    getCard: (cmsRef) => respond(cmsRef, toSnapshot),
    setStatus: (cmsRef, status) => respond(cmsRef, (card) => change(card, card.status, status)),
    setControls: (cmsRef, controls) =>
      respond(cmsRef, (card) => change(card, card.controls, controls)),
  };
}

function applyIfDue<T>(setting: Setting<T>): void {
  if (setting.pending && setting.pending.appliesAt <= Date.now()) {
    setting.current = setting.pending.value;
    delete setting.pending;
  }
}

function toSnapshot({ status, controls }: CardRecord): CardSnapshot {
  return {
    status: status.current,
    controls: controls.current,
    pending: {
      // A pending status always comes from a customer change, so it is never BLOCKED.
      ...(status.pending && { status: status.pending.value as CustomerCardStatus }),
      ...(controls.pending && { controls: controls.pending.value }),
    },
  };
}

// The global timer, not node:timers/promises, so tests can control the clock.
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function noResponse(): Promise<never> {
  return new Promise(() => {});
}
