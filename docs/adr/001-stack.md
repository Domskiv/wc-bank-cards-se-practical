# 001: TypeScript on Node.js with Fastify

**Context.** A small HTTP service, built in under a day, that must be easy to explain and change live. The hard part is handling an unreliable upstream, not the framework.

**Options.** Fastify, NestJS, Express.

**Decision.** Fastify with Zod for validation and Vitest for tests. Node.js runs the TypeScript directly, so there is no build step. Data is in memory, as the brief allows. NestJS adds modules and decorators this size does not need. Express needs more add-ons for logging and test injection.

**Consequences.** Business rules live in `src/domain` and `src/service` and do not import Fastify, so moving to another framework means rewriting only `src/http`. In-memory state means one running instance; see the README for what changes with more.
