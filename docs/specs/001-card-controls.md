# 001: Card lock/unlock and spending controls

Status: shipped
Branch: feat/001-card-controls
Areas: architecture, backend, security

## Problem

Customers need to lock a misplaced card and limit how a card can be used. The bank's Cards Management System (CMS) owns the truth, but it takes 1-3 seconds, drops about 1 in 10 calls, and can take up to 60 seconds to put a change into effect. The service must never tell a customer something the CMS has not confirmed.

## Acceptance criteria

- **AC1**: When a customer views their own card, they get the status and controls in force now, with any accepted but not yet effective change listed separately.
- **AC2**: When a customer locks or unlocks a card, the response is `202` with state `PENDING`, and the message says the old state still applies for up to a minute. If the card is already in that state and nothing is pending, the response is `200` with `APPLIED`.
- **AC3**: When a customer sends all four controls and the ones they are based on, the change is accepted in the same way. A missing, unknown, mistyped, fractional or out-of-range field gets `400` naming the field, and nothing reaches the CMS.
- **AC4**: When a CMS call gets no answer within 4 seconds, it is retried once.
- **AC5**: When a view still fails, the response is `503` and contains no status or controls.
- **AC6**: When a change still fails, the response is `504 CHANGE_UNCONFIRMED` and says it may or may not have gone through, including when the CMS did accept it.
- **AC7**: Lock and unlock requests for one card run in the order received, so a retry of an older one cannot overwrite a newer one. Controls changes do the same in a separate queue, so they never delay a lock.
- **AC8**: Another customer's card gives the same `404` as a card that does not exist, for every endpoint. A missing customer ID gives `401`.
- **AC9**: The CMS reference never appears in a response or a log line.
- **AC10**: A card blocked by the bank cannot be changed by the customer and gives `409`.
- **AC11**: The CMS stub follows the brief: 1-3 seconds, about 10% of calls unanswered, up to 60 seconds `PENDING`, then `APPLIED`.
- **AC12**: A controls change based on controls that are no longer the latest (pending or in force) gives `409 CONTROLS_CHANGED`, and nothing is sent. Repeating a change that is already set is allowed.
- **AC13**: When the current controls cannot be read for that check, the response is `503 CHANGE_NOT_SENT` and says nothing was changed.

## Out of scope

- UI, database, real sign-in, virtual cards, installments (not asked for in this story)
- Caching the last known status (risks showing something untrue)
- Circuit breaker, rate limiting, notifications, durable audit trail (next steps, listed in the README)

## Design

Routes call one service. The service checks ownership, orders changes per card, and calls the CMS through an interface. A wrapper around that interface adds the timeout and retry, so the stub can be swapped for a real client.

Decisions:

- Retry writes, because each one sends the final state ("set to LOCKED") and repeating it is harmless.
- `504 CHANGE_UNCONFIRMED` over "failed", because the CMS may have accepted a call it never answered.
- `404` over `403` for another customer's card, because `403` confirms that the card exists.
- Whole pesos over decimals, because it removes rounding and unit mistakes. Assumed maximum: 500,000.
- An error over a cached status when the CMS cannot be read.
- `basedOn` holds the controls the screen showed, over an opaque version, because an app that ignored `pendingChanges` would still send a current version and undo the pending change.
- No such check for lock and unlock: they mean the same on an old screen, and a lock must not be slowed down or refused.

## Security

- Worth protecting: control over someone else's card, and card identifiers.
- Untrusted input: customer ID header, card ID, request body. The header is trusted only because an API gateway is assumed to set it after sign-in.
- Ownership is checked before any CMS call (AC8). Bodies are allowlisted (AC3). No card number, expiry or CVV exists anywhere in the service. The CMS reference stays internal (AC9).

## Tasks

- [x] 1. CMS stub, timeout and retry (AC4, AC11)
- [x] 2. View card with ownership (AC1, AC5, AC8, AC9)
- [x] 3. Lock and unlock (AC2, AC6, AC7, AC10)
- [x] 4. Spending controls (AC3)
- [x] 5. README, and a check of the running service against the brief

## Notes

- Added after review: lock and unlock ignore any request body, because some HTTP clients always send a `Content-Type` header.
- Added after review: every change is logged before the CMS is called, so an unconfirmed change can be investigated.
- Added after a final assessment: AC12, AC13 and the separate queues in AC7. A lock had waited 25 seconds behind three unanswered controls changes, and a change from an old screen had switched online payments back on.
