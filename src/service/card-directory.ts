export interface CardOwnership {
  cardId: string;
  customerId: string;
  /** The CMS's own name for the card. Internal: never return or log it. */
  cmsRef: string;
}

export interface CardDirectory {
  /** Takes the customer as well, so a card cannot be looked up without proving who owns it. */
  findOwned(customerId: string, cardId: string): Promise<CardOwnership | undefined>;
}

export function createCardDirectory(cards: CardOwnership[]): CardDirectory {
  const byId = new Map(cards.map((card) => [card.cardId, card]));
  return {
    findOwned: (customerId, cardId) => {
      const card = byId.get(cardId);
      return Promise.resolve(card?.customerId === customerId ? card : undefined);
    },
  };
}
