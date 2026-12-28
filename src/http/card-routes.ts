import type { FastifyInstance } from 'fastify';
import type { CardService } from '../service/card-service.ts';

interface CardParams {
  Params: { cardId: string };
}

export function registerCardRoutes(app: FastifyInstance, service: CardService): void {
  app.get<CardParams>('/cards/:cardId', async (request) => {
    const { cardId } = request.params;
    const card = await service.viewCard(request.customerId, cardId);
    // Fields are listed one by one so a new internal field can never leak by accident.
    return {
      cardId,
      status: card.status,
      controls: card.controls,
      pendingChanges: card.pending,
    };
  });
}
