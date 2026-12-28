import type { CardSnapshot } from '../domain/card.ts';
import type { CardDirectory, CardOwnership } from './card-directory.ts';
import type { CmsClient } from './cms-client.ts';
import { CardError } from './errors.ts';

export type CardService = ReturnType<typeof createCardService>;

export function createCardService(directory: CardDirectory, cms: CmsClient) {
  async function findCard(customerId: string, cardId: string): Promise<CardOwnership> {
    const card = await directory.findOwned(customerId, cardId);
    if (!card) throw new CardError('CARD_NOT_FOUND');
    return card;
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
  };
}
