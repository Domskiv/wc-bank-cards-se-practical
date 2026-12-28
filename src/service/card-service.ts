import type {
  CardSnapshot,
  ChangeState,
  CustomerCardStatus,
  SpendingControls,
} from '../domain/card.ts';
import type { CardDirectory, CardOwnership } from './card-directory.ts';
import { CmsCardBlockedError, type CmsClient } from './cms-client.ts';
import { CardError } from './errors.ts';
import { createKeyedQueue } from './keyed-queue.ts';

export type CardService = ReturnType<typeof createCardService>;

export function createCardService(directory: CardDirectory, cms: CmsClient) {
  const inOrder = createKeyedQueue();

  async function findCard(customerId: string, cardId: string): Promise<CardOwnership> {
    const card = await directory.findOwned(customerId, cardId);
    if (!card) throw new CardError('CARD_NOT_FOUND');
    return card;
  }

  async function changeCard(
    customerId: string,
    cardId: string,
    setting: 'status' | 'controls',
    send: (cmsRef: string) => Promise<ChangeState>,
  ): Promise<ChangeState> {
    const { cmsRef } = await findCard(customerId, cardId);
    // In order, because a late retry of an unlock must never undo a lock made after it. This cannot
    // stop a CMS that carries out a request after our timeout; that needs version numbers in the CMS.
    // Lock and unlock share a line. Controls have their own, so a slow one never delays a lock.
    return inOrder(`${cardId}:${setting}`, async () => {
      try {
        return await send(cmsRef);
      } catch (cause) {
        if (cause instanceof CmsCardBlockedError) throw new CardError('CARD_BLOCKED', cause);
        // Any other failure leaves the outcome unknown, so it must not be reported as "failed".
        throw new CardError('CHANGE_UNCONFIRMED', cause);
      }
    });
  }

  return {
    async viewCard(customerId: string, cardId: string): Promise<CardSnapshot> {
      const { cmsRef } = await findCard(customerId, cardId);
      try {
        return await cms.getCard(cmsRef);
      } catch (cause) {
        // No fallback to an earlier status: it may no longer be true.
        throw new CardError('CARD_UNAVAILABLE', cause);
      }
    },

    setStatus(customerId: string, cardId: string, status: CustomerCardStatus) {
      return changeCard(customerId, cardId, 'status', (cmsRef) => cms.setStatus(cmsRef, status));
    },

    setControls(customerId: string, cardId: string, controls: SpendingControls) {
      return changeCard(customerId, cardId, 'controls', (cmsRef) =>
        cms.setControls(cmsRef, controls),
      );
    },
  };
}
