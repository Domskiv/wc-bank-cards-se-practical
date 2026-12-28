import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ChangeState, CustomerCardStatus, SpendingControls } from '../domain/card.ts';
import type { CardService } from '../service/card-service.ts';
import { parseControls } from './controls-body.ts';

interface CardParams {
  Params: { cardId: string };
}

type RequestedChange = { status: CustomerCardStatus } | { controls: SpendingControls };

// While a change is pending, each message says what can still happen, not just what was asked for.
const STATUS_MESSAGES: Record<CustomerCardStatus, Record<ChangeState, string>> = {
  LOCKED: {
    PENDING:
      'Your card is being locked. This can take up to a minute, and the card may still work until then.',
    APPLIED: 'Your card is locked.',
  },
  ACTIVE: {
    PENDING:
      'Your card is being unlocked. This can take up to a minute, and payments may be declined until then.',
    APPLIED: 'Your card is unlocked.',
  },
};

const CONTROLS_MESSAGES: Record<ChangeState, string> = {
  PENDING:
    'Your spending controls are being updated. This can take up to a minute, and the old ones apply until then.',
  APPLIED: 'Your spending controls are up to date.',
};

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

  // Separate scope, so ignoring the body applies to these two routes only. They need no body, and
  // a header that some HTTP clients always add must not stop a customer from locking a card.
  app.register((bodyless, _options, done) => {
    bodyless.removeAllContentTypeParsers();
    bodyless.addContentTypeParser('*', { parseAs: 'string' }, (_request, _body, parsed) =>
      parsed(null, undefined),
    );
    bodyless.post<CardParams>('/cards/:cardId/lock', (request, reply) =>
      setStatus(request, reply, 'LOCKED'),
    );
    bodyless.post<CardParams>('/cards/:cardId/unlock', (request, reply) =>
      setStatus(request, reply, 'ACTIVE'),
    );
    done();
  });

  app.put<CardParams>('/cards/:cardId/controls', async (request, reply) => {
    const { controls, basedOn } = parseControls(request.body);
    logRequested(request, { controls });
    const state = await service.setControls(
      request.customerId,
      request.params.cardId,
      controls,
      basedOn,
    );
    return sendChange(request, reply, { controls }, state, CONTROLS_MESSAGES[state]);
  });

  async function setStatus(
    request: FastifyRequest<CardParams>,
    reply: FastifyReply,
    status: CustomerCardStatus,
  ) {
    logRequested(request, { status });
    const state = await service.setStatus(request.customerId, request.params.cardId, status);
    return sendChange(request, reply, { status }, state, STATUS_MESSAGES[status][state]);
  }
}

// Logged before the CMS is called, so support can see what was asked for even if no answer comes.
function logRequested(request: FastifyRequest<CardParams>, requested: RequestedChange): void {
  const { cardId } = request.params;
  request.log.info({ customerId: request.customerId, cardId, requested }, 'card change requested');
}

function sendChange(
  request: FastifyRequest<CardParams>,
  reply: FastifyReply,
  requested: RequestedChange,
  state: ChangeState,
  message: string,
) {
  const { cardId } = request.params;
  request.log.info({ customerId: request.customerId, cardId, state }, 'card change accepted');
  return reply.code(state === 'APPLIED' ? 200 : 202).send({ cardId, requested, state, message });
}
