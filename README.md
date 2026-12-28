# Dominic Alwin Velasquez — SE Practical — WC Bank Cards

A small backend that lets a customer view, lock, unlock and set spending controls on a card. It sits in front of a Cards Management System (CMS) that is slow, sometimes never answers, and takes up to a minute to apply a change.

**The rule behind every decision: never tell the customer something the CMS has not confirmed.**

## 1. Run it

Needs Node.js 24 or newer. There is no build step.

```bash
npm ci
npm start        # http://127.0.0.1:3000
npm run check    # formatting, lint, types and tests
npm test         # tests only, about a second
```

Try it from Git Bash, macOS or Linux:

```bash
curl -H "x-customer-id: cust-001" http://127.0.0.1:3000/cards/card-001
curl -X POST -H "x-customer-id: cust-001" http://127.0.0.1:3000/cards/card-001/lock
curl -X PUT -H "x-customer-id: cust-001" -H "content-type: application/json" \
  -d '{"online":false,"overseas":false,"atm":true,"perTransactionLimit":2000}' \
  http://127.0.0.1:3000/cards/card-001/controls
```

Sample data: `cust-001` owns `card-001` (active) and `card-002` (blocked by the bank). `cust-002` owns `card-003`.

To see failures on demand, set `CMS_TIMEOUT_RATE=1` (the CMS never answers) or `CMS_MAX_APPLY_SECONDS=5` (changes apply sooner). See `.env.example`.

### API

Every request needs `x-customer-id`. Changes return `202` with `"state": "PENDING"`, or `200` with `"APPLIED"` if the card is already that way and nothing is pending.

| Request                    | Result                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /cards/{id}`          | What is in force now, with accepted but not yet effective changes under `pendingChanges` |
| `POST /cards/{id}/lock`    | Requests a lock                                                                          |
| `POST /cards/{id}/unlock`  | Requests an unlock                                                                       |
| `PUT /cards/{id}/controls` | Replaces all four: `online`, `overseas`, `atm`, `perTransactionLimit` (whole pesos)      |

```json
{
  "cardId": "card-001",
  "requested": { "status": "LOCKED" },
  "state": "PENDING",
  "message": "Your card is being locked. This can take up to a minute, and the card may still work until then."
}
```

Errors look like `{ "error": { "code", "message", "requestId" } }`:

| Status        | Code                 | Meaning                                                                      |
| ------------- | -------------------- | ---------------------------------------------------------------------------- |
| 400           | `INVALID_REQUEST`    | Bad input. Nothing changed. `details` names each wrong field in the controls |
| 401           | `NOT_SIGNED_IN`      | No customer ID                                                               |
| 404           | `CARD_NOT_FOUND`     | No such card, or it belongs to someone else                                  |
| 409           | `CARD_BLOCKED`       | The bank blocked the card, so the customer cannot change it                  |
| 404           | `NOT_FOUND`          | No such address                                                              |
| 413, 414, 415 | `INVALID_REQUEST`    | Body or address too long, or body is not JSON                                |
| 500           | `INTERNAL_ERROR`     | A bug on our side                                                            |
| 503           | `CARD_UNAVAILABLE`   | The CMS did not answer, so no status is shown                                |
| 504           | `CHANGE_UNCONFIRMED` | The CMS did not answer, so the change may or may not have happened           |

## 2. Key decisions and trade-offs

**Code layout.** `src/http` (routes) → `src/service` (ownership, ordering) → `CmsClient` interface → `src/cms` (timeout, retry, stub). A real CMS client would replace only the stub.

1. **Slow CMS: wait 4 seconds, then retry once.** Normal calls take 1-3 seconds. One retry cuts unanswered calls from about 1 in 10 to about 1 in 100. _Trade-off:_ the worst case is about 8.5 seconds, or longer if another change to the same card is ahead of it.
2. **Retrying a change is safe** because each call sends the final state ("set to LOCKED"), not a toggle.
3. **A timed-out change is "unconfirmed", never "failed".** The CMS may have accepted it and lost only the answer. The stub simulates both cases. Viewing the card shows what the CMS has now.
4. **Pending is not done.** A card with a pending lock still shows `ACTIVE`, because it can still be used. _Trade-off:_ less reassuring, but true.
5. **No cached status.** If the CMS cannot be read, the customer gets an error, not an old answer. _Trade-off:_ about 1 in 100 views fails.
6. **Changes to one card run in order.** Otherwise a late retry of an unlock could undo a newer lock. _Trade-off:_ this works within one running instance only, and it assumes the CMS never carries out a request after we stopped waiting for it. If it can, a very late unlock could still undo a newer lock, and only version numbers in the CMS would prevent that. The stub does not simulate this, so it is my first question for the Tech Lead.
7. **Another customer's card looks like a missing card**, so nobody can find out which card IDs exist. Ownership is checked before the CMS is called.
8. **Card data.** No card number, expiry or CVV exists in this service. The CMS reference never reaches responses or logs, and a test checks that.
9. **API shape.** I kept the suggested endpoints, and added `pendingChanges` to the view so the app can show both facts.

**Assumptions:** an API gateway signs the customer in, sets `x-customer-id` and removes any value the caller sent. Limits are whole pesos from 1 to 500,000. Controls can be changed on a locked card. A newer change replaces a pending one.

## 3. Left out, and what I would do next

Left out on purpose: UI, database, real sign-in, virtual cards and installments.

Next, in this order:

1. A real CMS client, with contract tests against SIT.
2. Ordering that works across several instances, using a shared lock or CMS version numbers.
3. A permanent audit trail of who changed what. Today the request and its outcome are only log lines.
4. Rate limiting, and a circuit breaker so a CMS outage fails fast.
5. Metrics and alerts for CMS timeouts, unconfirmed changes and time spent pending.
6. A push notification when a change is applied, or never is.

## 4. Questions before production

For the Product Owner:

1. If a stolen card is used while its lock is pending, who carries the loss, and what should we tell the customer?
2. Should unlocking, or raising a limit, need an extra step such as an OTP?
3. What are the real minimum and maximum limits? Do they differ for credit and debit cards? Is "no limit" allowed?
4. Which transactions should a lock not stop, such as subscriptions, refunds or installments?
5. How does a peso limit apply to purchases in other currencies?

For the Tech Lead:

1. Can a request that timed out still be carried out later? Does the CMS accept a request ID or version number?
2. What happens when a second change arrives while one is pending?
3. Can a change stay `PENDING` for over 60 seconds, or be rejected after it was accepted?
4. Does the Cards Tribe, or any other channel, change the same cards or use these endpoints?
5. Who owns performance and security testing?

## 5. AI usage

**Tools:** Claude Code (Claude Opus 5.6), guided by devflow, a Claude Code plugin I made so the AI follows general best practices and the principles I have picked up from my own experience as a developer. It requires an approved spec before code, tests first, an independent review against the spec, and my approval before anything is pushed.

**What it generated:** the plan, code, tests and first draft of this README, from the exam brief. I approved the stack, scope and assumptions before any code was written.

**How the AI's output was checked, using the AI:**

- Tests were written before the code for each feature and seen to fail first.
- 16 important behaviors were broken on purpose, one at a time, such as removing the ownership check or the ordering of changes. The tests caught all 16.
- Two separate AI reviews of the finished code, one of them without access to the build conversation, found that some HTTP clients could not lock a card, and that the test for leaked CMS references did not cover changes. Both were fixed, starting with a failing test.
- The running service was called over HTTP with a normal CMS, one that never answers, and the default settings.

**Example:** the newest TypeScript is 7.1, but the lint plugin supports only versions below 6.1. Checking the published version ranges before installing caught this, so TypeScript is pinned to 6.0 and type-aware linting works.

**What I verified myself:** I ran seven scenarios by hand, using a local page that Claude Code built around this code (not in this repository). It let me choose which CMS replies get lost, and it shortened the 60-second wait.

- **Viewing:** the backend asks the CMS every time. It does not fall back to an earlier status, because that may not be true anymore.
- **Locking:** the page has a pretend shop that follows the status in the CMS. A payment still went through while the lock was pending, and was declined once it applied. Accepted and locked are two different things.
- **Spending controls:** they took effect only after the CMS applied them. A limit with centavos was rejected by our own check, so nothing changed.
- **One lost reply:** the backend waited 4 seconds, retried and recovered. The retry says "lock" again, so it cannot open the card.
- **Total silence:** I got "may or may not have gone through", then viewed the card to find the real outcome. It is unknown, so it cannot be called failed.
- **Unlock, then a quick lock:** one running copy kept the order. Two running copies left the card open, which is the limit described in section 2.
- **Requests that should be refused:** a stranger's card, a missing card, no customer ID, a bank-blocked card and an invalid limit were all refused. A stranger's card gets the same reply as a missing one, because "not yours" would reveal that the card exists.

## 6. How I would operate on this squad

**Getting productive in a shared codebase.** I start by setting the app up and going through every Cards flow myself, so I know what customers already rely on. Then I find out which screens and APIs the Cards Tribe also uses, and who to ask. My first change would be small and reviewed by them. I would tell them before changing anything shared, because we ship on the same release train.

**When a story is unclear and the Product Owner is slow to reply.** First I check whether the answer is already in the story, the code or with the Tech Lead. If only the Product Owner can decide, I send one specific question with the option I recommend, and work on the parts that do not depend on it. If the choice is small and easy to change, I write down my assumption and continue, as I did with the maximum limit here. If it affects money, security or what we tell the customer, I do not release a guess. I raise it with the Project Manager early, so the delay is visible.

**Working with the Quality Engineers.** I talk to them before I write code, not only when a feature is ready, because they know the app well. We agree on what "done" means and on the failure cases, such as a timeout or a second tap while a change is pending. I would share a CMS stub like this one, so they can force those failures without waiting for the shared SIT environment or for test cards, which take 3-5 working days. I automate the checks we agree on, and explain any behavior that is unclear.

**If the Product Owner wants the status to always update instantly.** I would say no to showing "Locked" instantly, and explain why: until the CMS applies the lock, the card can still be used. When I tested this with a pretend payment, it went through while the lock was pending. What we can do is respond as soon as the customer taps, with "Locking your card", refresh the status until the CMS confirms it, and send a notification when it is done. I would also ask the bank whether the CMS vendor can apply locks faster, because that is the real fix.
