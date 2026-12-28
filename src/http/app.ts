import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { CardService } from '../service/card-service.ts';
import { registerCardRoutes } from './card-routes.ts';
import { NotSignedInError, registerErrorHandling, sendUnreadable } from './errors.ts';

declare module 'fastify' {
  interface FastifyRequest {
    customerId: string;
  }
}

const CUSTOMER_ID = /^[A-Za-z0-9-]{1,64}$/;

export function buildApp(
  service: CardService,
  logger: NonNullable<FastifyServerOptions['logger']>,
): FastifyInstance {
  const app = Fastify({
    logger,
    bodyLimit: 10_000,
    genReqId: () => randomUUID(),
    // Without this, unusable addresses get Fastify's own error format, which repeats the address.
    frameworkErrors: (error, request, reply) => {
      void sendUnreadable(error.statusCode ?? 400, request, reply);
    },
  });
  registerErrorHandling(app);

  app.decorateRequest('customerId', '');
  // The API gateway is assumed to set this header after sign-in and to strip any value the
  // caller sent. This service must never be reachable except through that gateway.
  app.addHook('onRequest', (request, _reply, done) => {
    const customerId = request.headers['x-customer-id'];
    if (typeof customerId !== 'string' || !CUSTOMER_ID.test(customerId)) {
      return done(new NotSignedInError());
    }
    request.customerId = customerId;
    done();
  });

  registerCardRoutes(app, service);
  return app;
}
