# Dominic Alwin Velasquez — SE Practical — WC Bank Cards

A small backend that lets a customer view, lock, unlock and set spending controls on a card. It sits in front of a Cards Management System (CMS) that is slow, sometimes never answers, and takes up to a minute to apply a change.

**The rule behind every decision: never tell the customer something the CMS has not confirmed.**

## 1. Run it

Needs Node.js 24 or newer. There is no build step.

```bash
npm ci
npm start        # http://127.0.0.1:3000
npm test         # tests only
npm run check    # formatting, lint, types and tests
```

Try it from Git Bash, macOS or Linux:

```bash
curl -H "x-customer-id: cust-001" http://127.0.0.1:3000/cards/card-001
curl -X POST -H "x-customer-id: cust-001" http://127.0.0.1:3000/cards/card-001/lock
curl -X PUT -H "x-customer-id: cust-001" -H "content-type: application/json" \
  -d '{"online":false,"overseas":false,"atm":true,"perTransactionLimit":2000,"basedOn":{"online":true,"overseas":false,"atm":true,"perTransactionLimit":5000}}' \
  http://127.0.0.1:3000/cards/card-001/controls
```

**Postman:** with the service running, click **Import** and paste any `curl` command above. It fills in the method, URL, headers and body. Use the desktop app, because the web version needs Postman's desktop agent to reach `127.0.0.1`. If a controls change returns `409 CONTROLS_CHANGED`, view the card and copy its latest controls into `basedOn`.

`cust-001` owns `card-001` (active) and `card-002` (blocked by the bank). `cust-002` owns `card-003`. To see failures, set `CMS_TIMEOUT_RATE=1` (the CMS never answers). See `.env.example`.

| Request                    | Result                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /cards/{id}`          | What is in force now, plus accepted changes not yet in force under `pendingChanges`          |
| `POST /cards/{id}/lock`    | Requests a lock                                                                              |
| `POST /cards/{id}/unlock`  | Requests an unlock                                                                           |
| `PUT /cards/{id}/controls` | Replaces all four controls. `basedOn` is the controls the customer's screen showed (see 2.7) |

Changes return `202 PENDING`, or `200 APPLIED` if the card is already that way. Errors have a `code`, a message for the customer and a `requestId`:

| Status       | Code                 | Meaning                                                               |
| ------------ | -------------------- | --------------------------------------------------------------------- |
| 400, 413-415 | `INVALID_REQUEST`    | Bad input, nothing changed. `details` names each wrong controls field |
| 401          | `NOT_SIGNED_IN`      | No customer ID                                                        |
| 404          | `CARD_NOT_FOUND`     | No such card, or it belongs to someone else                           |
| 409          | `CARD_BLOCKED`       | The bank blocked the card                                             |
| 409          | `CONTROLS_CHANGED`   | The change came from an old screen, nothing changed                   |
| 503          | `CARD_UNAVAILABLE`   | The CMS did not answer, so no status is shown                         |
| 503          | `CHANGE_NOT_SENT`    | The current controls could not be checked, nothing changed            |
| 504          | `CHANGE_UNCONFIRMED` | The CMS did not answer, so the change may or may not have happened    |

## 2. Key decisions and trade-offs

`src/http` (routes) → `src/service` (ownership, ordering) → `CmsClient` interface → `src/cms` (timeout, retry, stub). A real CMS client would replace only the stub.

1. **Slow CMS: wait 4 seconds, then retry once.** Normal calls take 1-3 seconds. One retry cuts unanswered calls from about 1 in 10 to 1 in 100. Retrying is safe because each call sends the final state ("set to LOCKED"), not a toggle. _Trade-off:_ up to about 8.5 seconds per CMS call.
2. **A timed-out change is "unconfirmed", never "failed".** The CMS may have accepted it and lost only the answer. The stub simulates both cases.
3. **Pending is not done.** A card with a pending lock still shows `ACTIVE`, because it can still be used. _Trade-off:_ less reassuring, but true.
4. **No cached status.** If the CMS cannot be read, the customer gets an error, not an old answer. _Trade-off:_ about 1 in 100 views fails.
5. **Lock and unlock share one queue per card**, so a late retry of an unlock cannot undo a newer lock. _Trade-off:_ a lock can still wait behind an unanswered unlock. This works within one running instance, and only if the CMS never carries out a request after we stopped waiting for it.
6. **Controls have their own queue**, so slow controls changes never delay a lock.
7. **A controls change from an old screen is refused.** `PUT` replaces all four settings, so it could quietly undo a newer change. This is why I added `basedOn` to the suggested body. _Trade-off:_ one more CMS call, usually 1-3 seconds. Another channel could still change the card between our check and our change.
8. **Card data stays protected.** Another customer's card looks like a missing one. No card number, expiry or CVV exists here, and the CMS reference never reaches responses or logs.

**Assumptions:** an API gateway signs the customer in, sets `x-customer-id` and removes any value the caller sent. Limits are whole pesos from 1 to 500,000. Controls can be changed on a locked card. Status and controls are separate settings in the CMS, and a newer change replaces a pending one.

## 3. Left out, and what I would do next

Left out on purpose: UI, database, real sign-in, virtual cards and installments. Next, in this order:

1. A real CMS client, with contract tests against SIT.
2. Ordering across several instances, using a shared lock or CMS version numbers.
3. A permanent audit trail of who changed what. Today it is only log lines.
4. Rate limiting, a circuit breaker, and alerts on timeouts and unconfirmed changes.
5. A push notification when a change is applied, or never is.

## 4. Questions before production

**Product Owner**

1. If a stolen card is used while its lock is pending, who carries the loss, and what do we tell the customer?
2. Should unlocking, or raising a limit, need an extra step such as an OTP?
3. What are the real limits, and is "no limit" allowed? How do they apply to other currencies?
4. Which transactions should a lock not stop, such as subscriptions, refunds or installments?

**Tech Lead**

1. Can a request that timed out still be carried out later? Does the CMS accept a request ID or version number?
2. What happens when a second change arrives while one is pending? Are status and controls really independent?
3. Can a change stay `PENDING` for over 60 seconds, or be rejected after it was accepted?
4. Does the Cards Tribe, or any other channel, change the same cards or use these endpoints?

## 5. AI usage

**Tools:** Claude Code (Claude Opus 5.6), guided by devflow, a Claude Code plugin I made so the AI follows general best practices and the principles I have picked up from my own experience as a developer.

**What it generated:** the plan, code, tests and drafts of this README. I approved the stack, scope and assumptions before any code was written.

**What I changed:** I had the finished work assessed again with devflow. Two of the problems it found needed a decision, and Claude Code reproduced both. I decided what to do, and Claude Code wrote the fixes.

- **Locks got their own queue.** A lock had waited 25 seconds behind three unanswered controls changes, while the card still worked. A lock is the most urgent action, because the card may be stolen. I kept lock and unlock together, because there the order matters.
- **Changes from an old screen are refused.** Turning online payments off, then ATM off from an old screen, had switched online back on without a warning. A few extra seconds are better than that for a bank. I did not add this check to locks, which must not be slowed down or refused.

**What I verified myself:** I ran seven scenarios by hand on an earlier version, using a local page that Claude Code built around this code (not in this repository). In one, a pretend payment still went through while a lock was pending, and was declined once it applied. In another, two running copies left a card open after an unlock and a quick lock, which is the limit in 2.5.

**How the AI checked its own output:** 28 important behaviors were broken on purpose, one at a time. Two breaks got past the tests at first, so tests were added, and all 28 are now caught. Two AI reviews also found that some HTTP clients could not lock a card, which was fixed. Tests were written before the code, but committed together with it, so the history does not show that.

## 6. How I would operate on this squad

**Shared codebase.** I start by setting the app up and going through every Cards flow myself, so I know what customers already rely on. Then I find out which screens and APIs the Cards Tribe also uses. My first change would be small and reviewed by them, and I would tell them before changing anything shared.

**Unclear story, slow Product Owner.** First I check whether the answer is already in the story, the code or with the Tech Lead. If only the Product Owner can decide, I send one specific question with the option I recommend, and work on the parts that do not depend on it. For a small choice I write down my assumption and continue. If it affects money, security or what we tell the customer, I do not release a guess, and I tell the Project Manager early.

**Quality Engineers.** I talk to them before I write code, not only when a feature is ready, because they know the app well. We agree on what "done" means and on the failure cases. I would share a CMS stub like this one, so they can force those failures without waiting for SIT or test cards.

**"Always update instantly."** I would say no to showing "Locked" instantly, because the card can still be used until the CMS applies the lock. I saw this in my own test. Instead, we can respond as soon as the customer taps with "Locking your card", refresh until the CMS confirms it, and send a notification. I would also ask whether the CMS vendor can apply locks faster, because that is the real fix.
