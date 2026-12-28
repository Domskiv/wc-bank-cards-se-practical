import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { CardError, type CardErrorCode } from '../service/errors.ts';

export interface FieldProblem {
  field: string;
  message: string;
}

export class InvalidRequestError extends Error {
  readonly details: FieldProblem[];

  constructor(details: FieldProblem[]) {
    super('Invalid request');
    this.name = 'InvalidRequestError';
    this.details = details;
  }
}

export class NotSignedInError extends Error {}

const CARD_ERRORS: Record<CardErrorCode, { status: number; message: string }> = {
  // Also used for another customer's card, so nobody can find out which card IDs exist.
  CARD_NOT_FOUND: { status: 404, message: "We couldn't find that card." },
  CARD_UNAVAILABLE: {
    status: 503,
    message: "We can't show your card's status right now. Please try again in a moment.",
  },
  CARD_BLOCKED: {
    status: 409,
    message: 'The bank has blocked this card, so it can only be changed by contacting us.',
  },
  CONTROLS_CHANGED: {
    status: 409,
    message:
      'Your spending controls have changed since you opened them. Nothing was changed just now, so please check them and try again.',
  },
  CHANGE_NOT_SENT: {
    status: 503,
    message:
      "We couldn't check your current spending controls, so nothing was changed. Please try again in a moment.",
  },
  CHANGE_UNCONFIRMED: {
    status: 504,
    message:
      "We couldn't confirm your change. It may or may not have gone through, so please check your card before relying on it.",
  },
};

export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) =>
    sendError(request, reply, 404, 'NOT_FOUND', 'There is nothing at this address.'),
  );

  app.setErrorHandler<FastifyError | Error>((error, request, reply) => {
    if (error instanceof CardError) {
      const { status, message } = CARD_ERRORS[error.code];
      logCardError(error, request);
      return sendError(request, reply, status, error.code, message);
    }
    if (error instanceof NotSignedInError) {
      return sendError(request, reply, 401, 'NOT_SIGNED_IN', 'Please sign in again.');
    }
    if (error instanceof InvalidRequestError) {
      const message = 'Please check the details and try again. Nothing was changed.';
      return sendError(request, reply, 400, 'INVALID_REQUEST', message, error.details);
    }
    // Fastify's own rejections, such as malformed JSON or an oversized body.
    if ('statusCode' in error && error.statusCode && error.statusCode < 500) {
      return sendUnreadable(error.statusCode, request, reply);
    }
    request.log.error({ err: error }, 'unexpected error');
    return sendError(request, reply, 500, 'INTERNAL_ERROR', 'Something went wrong on our side.');
  });
}

/** Also used for addresses Fastify rejects before the error handler above can run. */
export function sendUnreadable(status: number, request: FastifyRequest, reply: FastifyReply) {
  const message = "We couldn't read that request. Nothing was changed.";
  return sendError(request, reply, status, 'INVALID_REQUEST', message);
}

function logCardError(error: CardError, request: FastifyRequest): void {
  const cause = error.cause instanceof Error ? error.cause.message : undefined;
  const { cardId } = request.params as { cardId?: string };
  request.log.warn({ code: error.code, customerId: request.customerId, cardId, cause });
}

function sendError(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: FieldProblem[],
) {
  return reply
    .code(status)
    .send({ error: { code, message, ...(details && { details }), requestId: request.id } });
}
