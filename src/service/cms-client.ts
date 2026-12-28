import type {
  CardSnapshot,
  ChangeState,
  CustomerCardStatus,
  SpendingControls,
} from '../domain/card.ts';

/**
 * What this service needs from the bank's Cards Management System (CMS).
 * Changes state the final value ("set to LOCKED"), never a toggle, so repeating one is harmless.
 */
export interface CmsClient {
  getCard(cmsRef: string): Promise<CardSnapshot>;
  setStatus(cmsRef: string, status: CustomerCardStatus): Promise<ChangeState>;
  setControls(cmsRef: string, controls: SpendingControls): Promise<ChangeState>;
}

/** No answer arrived in time. The CMS may still have carried out the request. */
export class CmsTimeoutError extends Error {
  constructor(operation: string, attempts: number) {
    super(`CMS did not answer ${operation} after ${attempts} attempt(s)`);
    this.name = 'CmsTimeoutError';
  }
}

/** The CMS answered and refused the change, so nothing was changed. */
export class CmsCardBlockedError extends Error {
  constructor() {
    super('CMS refused the change because the bank has blocked the card');
    this.name = 'CmsCardBlockedError';
  }
}
