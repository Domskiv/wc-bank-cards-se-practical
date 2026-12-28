# WC Bank Card Controls

Backend that lets a customer view, lock, unlock and set spending controls on a card, in front of a slow and unreliable Cards Management System (CMS).

## Commands

- Install: `npm ci`
- Run locally: `npm start`
- Check everything: `npm run check` (format, lint, types, tests)
- Run one test file: `npx vitest run test/<name>.test.ts`

## Architecture

`src/http` (routes) → `src/service` (ownership, ordering, use cases) → `CmsClient` interface → `src/cms/resilient-cms.ts` (timeout, retry) → `src/cms/cms-stub.ts`. `src/main.ts` wires them together.

## Conventions

- Never report a change as done until the CMS says `APPLIED`. A timed-out change is unconfirmed, not failed.
- Never put a CMS reference in a response, log or error message.
- Money is a whole number of pesos.
- `src/domain` and `src/service` do not import Fastify or Zod.
- Imports use the `.ts` extension, because Node.js runs the source directly.

## Workflow

- Each feature has a spec in `docs/specs/`. The spec is the source of truth for scope.
- Work on a branch, never directly on `main`.
