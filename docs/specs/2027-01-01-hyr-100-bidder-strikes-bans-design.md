# HYR-100 Bidder strikes and bans - Design

Date: 2027-01-01
Ticket: HYR-100, scoped to bidder strikes and bans. Athlete strikes already exist (HYR-17 spec `2026-12-13-hyr-17-strike-system-design.md`, HYR-18 trust score). This design mirrors them where sensible.
Scope: backend only (API, Prisma). No web, no shared-package change. Staff web UI is HYR-112.

Written without a live reviewer. Every decision is listed in section 10 for the coordinator to overrule before the plan is built. Section 3 lists the proposed threshold defaults for approval.

## 1. What exists today

- `Bidder` is a guest identity: `email` (unique), `stripeCustomerId`, saved card, `tokenVersion`. No strike, no ban. `Strike`, `Athlete.strikeCount`, `isBanned` are athlete-only.
- Athlete pattern to mirror: `src/trust/strike-policy.ts` (threshold), `strike-recorder.db.ts` (`recordStrike(tx, input)`: lock row, insert with `skipDuplicates`, recount, ban on transition, inside the caller's transaction), `usecases/reverse-strike`, `StaffStrikeController` with `@StaffAudited`.
- Every bidder payment failure converges in one place. `RunnerUpFallback.fallBackFrom` (`src/auctions/usecases/settle-auctions/runner-up-fallback.ts`) ends either in `db.handOver` (winner `WON -> PAYMENT_FAILED`, runner-up promoted) or `db.markPaymentFailed` (`failedBidId` set). Three callers:
  1. `SettleAuctionsUsecase.fail`: off-session charge declined at close.
  2. `ResolvePaymentActionsUsecase` (line ~150): SCA window (HYR-70/75) lapsed without the bidder confirming. Gives no strike (D2).
  3. `ResolveStuckSettlementUsecase.fail`: staff force-fails a stuck settlement.
  Both db writes already flip the bid to `PAYMENT_FAILED` under a CAS in one transaction, which is where the strike belongs.
- Bidder disputes (`src/disputes`, HYR-19): `Dispute.raisedBy` is the bidder id. Staff resolves `REFUND` (bidder wins, athlete is struck) or `UPHOLD` (`ResolveDisputeUsecaseDb.uphold`, dispute `RESOLVED_UPHELD`, bidder lost). `UPHOLD` is the "lost dispute" for a bidder.
- Stripe chargebacks (`ChargeDisputeHandler`, `charge.dispute.closed` with status `lost`) only log today. Different mechanism from `src/disputes`. See follow-ups.
- Bid time: `PlaceBidUsecase.cardedBidder` verifies the bidder token, loads the bidder, then `preflight` reads the auction and runs `findBidRuleViolation`, all before `authorize` creates the Stripe hold. A ban check in `cardedBidder` therefore rejects before any money moves.
- Staff surface: `StaffGuard` (no roles), `@StaffAudited({ action, targetType, targetParam, bodyFields })`, `staff-audit.coverage.spec.ts` (every staff mutation must be audited).
- Config: `EnvironmentVariables` class-validator class in `src/config/env.validation.ts`, exposed to modules through small injectable config classes (`BidderTokenConfig` pattern).
- Runbook `docs/runbooks/strikes-and-bans.md` covers athlete strikes; this ticket extends it.

## 2. Goals and non-goals

Goals:

1. A bidder strike ledger (`bidder_strikes` table), one row per offence, reversible, expiring with age.
2. Strikes recorded atomically with the event that caused them: unpaid settlement (card declined) and lost dispute. An abandoned SCA gives no strike.
3. Threshold bans: temporary ban at N active strikes, permanent ban at M. Enforced at bid time with `bidder_banned`.
4. Staff API (staff guard, audited): list strikes and ban status, manual ban, unban, remove a strike.
5. Thresholds are env-configurable with documented defaults.

Non-goals (follow-up tickets, section 9): Redis throttler, bid-velocity and card-testing limits, voiding a banned athlete's auctions, Turnstile, staff web UI (HYR-112), ban notification email, chargeback-lost strikes, card-fingerprint ban evasion defence, handling a banned bidder's in-flight leading bids.

## 3. Proposed threshold defaults (for approval)

| Env var | Default | Meaning |
|---|---|---|
| `BIDDER_STRIKE_TEMP_BAN_THRESHOLD` | 3 | Active strikes that trigger a temporary ban |
| `BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD` | 5 | Active strikes that trigger a permanent ban |
| `BIDDER_TEMP_BAN_DAYS` | 14 | Length of a temporary ban |
| `BIDDER_STRIKE_EXPIRY_DAYS` | 180 | A strike stops counting this long after it was created |

Validation: all integers, thresholds >= 1, permanent threshold strictly greater than temporary (checked at boot so a bad deploy fails fast), days >= 1.

Each strike weighs 1; no per-reason weights (YAGNI, revisit with data).

Worked example with defaults: strikes 1 and 2 only warn (no user-facing effect). Strike 3: 14-day ban. Ban lapses on day 14; the bidder bids again with 3 active strikes. A fourth strike inside 180 days bans for another 14 days. The fifth active strike bans permanently. A bidder who stays clean for 180 days after a strike sheds it.

## 4. Decisions

### D1 Identity: the `Bidder` row (email-keyed)

Strike and ban attach to `Bidder.id`. A banned person can evade with a new email and card. Known limitation, not solved here: the fix is a card fingerprint or Stripe customer-level block (follow-up F5). Manual ban by staff is the stopgap.

### D2 Triggers and reason codes

| Trigger | Reason code | Recorded where | Counts |
|---|---|---|---|
| Card declined at close, winner fails to pay | `payment_failed` | `handOver` / `markPaymentFailed` tx, called from `SettleAuctionsUsecase.fail` | yes |
| SCA window lapsed without confirmation | none | | no: the bidder may never have seen the email, the 24 h window already protects them |
| Staff force-fails a stuck settlement | none | | no, operational fault is not bidder fault |
| Dispute resolved `UPHOLD` | `dispute_lost` | `ResolveDisputeUsecaseDb.uphold` tx | yes |
| Dispute resolved `REFUND` | none | | no, bidder was right |
| Dispute raised, open | none | | no |
| Stripe chargeback lost | none in this ticket | | follow-up F3 |
| Bid-time decline (`card_declined`), no `WON` bid | none | | no: no obligation exists yet; that is card-testing, belongs to velocity limits |

Mechanism: `FallbackInput` gains an optional `strikeReason` (`'payment_failed'`). When present, `handOver` and `markPaymentFailed` call the recorder with the failed bid's bidder inside their existing transaction; when absent (staff force-fail, SCA lapse) nothing is recorded. The failed bidder is the `WON` bid being flipped, so the strike and the flip commit together or not at all.

Why `dispute_lost` strikes by default: a rejected dispute means staff found the bidder's claim unfounded. Counter-risk: it discourages legitimate disputes. Mitigations: strikes are reversible (D6), the threshold is 3, and the ban is temporary first. Resolved (Q2): yes, strike, reversible.

### D3 Ledger (schema)

New table `bidder_strikes`:

```
id                   cuid pk
bidder_id            fk bidders(id)
reason               text            (closed union, section 5)
triggering_auction_id  text null, fk auctions(id) on delete set null
reversed_at          timestamptz(3) null
reversed_by          text null       (staff id, no FK, same as Strike.reversedBy)
created_at           timestamptz(3) default now()
unique (bidder_id, triggering_auction_id)   -- one strike per bidder per auction, nulls allowed
index (bidder_id, created_at)
```

`bidders` gains `banned_at timestamptz(3) null`, `ban_expires_at timestamptz(3) null`, `ban_reason text null`.

No stored strike count. Because strikes expire, a stored rollup goes stale without a job; the count is computed on read (`reversed_at IS NULL AND created_at > now() - expiry`). The `(bidder_id, created_at)` index serves it.

Ban state:

- Not banned: `banned_at IS NULL`.
- Temporary: `banned_at` set, `ban_expires_at` set. Active while `ban_expires_at > now`.
- Permanent: `banned_at` set, `ban_expires_at` null.
- `ban_reason`: `strike_limit` or `manual`.

Expiry is lazy: a temporary ban stops blocking when its time passes; no job clears the columns (they remain as history until the next ban or an unban). "Is banned now" is one pure function.

### D4 Recorder

`recordBidderStrike(tx, input, policy)` in `src/bidders/bidder-strike-recorder.db.ts`, a free function taking the caller's transaction client (same reason as HYR-17 D4: the strike must commit with the outcome flip). Steps:

1. `SELECT ... FROM bidders WHERE id = $1 FOR UPDATE` (serialises concurrent strikes for one bidder).
2. `createMany skipDuplicates` on the unique index. Replay returns `{ recorded: false }` with no ban change.
3. Count active strikes (now minus expiry, not reversed).
4. Decide the ban with the pure `decideBan(activeCount, currentBan, now, policy)`:
   - count >= permanent threshold and not already permanent: permanent ban.
   - else count >= temporary threshold and no ban active now: temporary ban until `now + days`.
   - else: no change. An active ban is never shortened or re-set by a later strike (a permanent ban is never downgraded).
5. Apply with an update on `bidders`, return `{ recorded, activeCount, ban: 'none' | 'temporary' | 'permanent' }`.

No refresh tokens to revoke (bidders have a 24 h access token and no refresh). No token version bump needed: the ban is checked on every bid from the database.

### D5 Enforcement at bid time

In `PlaceBidUsecase.cardedBidder`, after `assertCurrent` and before the `card_required` check: if `isBidderBanned(bidder, now)` throw `ForbiddenError('bidder_banned')`, log the detail (bidder id, expiry or permanent) at `warn`. `findBidder` selects the three new columns. The check runs before `preflight` and `authorize`, so no Stripe hold is created for a banned bidder.

Clock: the service uses `new Date()`; the ban window is days long, so app vs DB clock skew is irrelevant. (Auction close timing keeps using `dbNow`.)

Not re-checked inside `withLockedAuction`: a ban landing between the check and the lock (milliseconds) lets that one bid through. Accepted; the bid would be resolved by the normal flow.

HTTP: `ForbiddenError` maps to 403. `card_required` is also a 403 code, so clients distinguish by code. Response body carries only the code; `ban_expires_at` in the error body is follow-up F2.

### D6 Reversal and unban

- Remove a strike (staff): sets `reversed_at`, `reversed_by`, keeps the row. Usecase `reverse-bidder-strike` (lock bidder, CAS not-reversed to reversed, recount). Errors: `bidder_strike_not_found` (404), `bidder_strike_already_reversed` (409). If the bidder has a `strike_limit` ban and the recount falls below the temporary threshold, the ban is lifted. A ban with a higher-level count, or `manual`, is left alone (staff uses unban).
- Unban (staff): clears the three ban columns. Does not touch strikes. Works on any ban kind. The bidder keeps their strikes, so the next strike at or above the temporary threshold bans again. If staff want a clean slate they remove strikes too. `bidder_not_banned` (409) if no active ban.
- Manual ban (staff): body `{ durationDays?: number, reason?: string }`. `durationDays` absent = permanent; present = temporary (1 to 365). Sets `ban_reason = 'manual'`. Overwrites an existing ban (staff is the override). `reason` is free text for the audit detail only (length 500, not stored on `bidders`).

### D7 Staff API

All under `StaffGuard`, mutations `@StaffAudited`, reads `Cache-Control: no-store`.

| Route | Audit action | Returns | Errors |
|---|---|---|---|
| `GET /staff/bidders/:bidderId/strikes` | none (read) | strikes (id, reason, auctionId, createdAt, reversedAt), `activeCount`, ban block (`isBanned`, `bannedAt`, `banExpiresAt`, `banReason`), thresholds in force | `bidder_not_found` 404 |
| `POST /staff/bidders/:bidderId/ban` | `bidder.ban`, body fields `durationDays`, `reason` | 204 | `bidder_not_found` 404 |
| `POST /staff/bidders/:bidderId/unban` | `bidder.unban` | 204 | `bidder_not_found` 404, `bidder_not_banned` 409 |
| `POST /staff/bidder-strikes/:strikeId/reverse` | `bidder_strike.reverse`, targetType `bidder_strike` | 204 | `bidder_strike_not_found` 404, `bidder_strike_already_reversed` 409 |

Lists are not paginated (a bidder's strike list is small, capped by the expiry and the bans); pagination is not a follow-up unless data shows otherwise. Staff finding a bidder by email is not in scope (HYR-112 UI will need `GET /staff/bidders?email=`; flagged as F6 so the UI ticket does not surprise anyone).

### D8 Branded types

New: `BidderStrikeId` with `bidderStrikeId()` in `src/common/ids.ts` (code `bidder_strike_id_invalid`). Existing `BidderId`, `AuctionId`, `StaffId` reused. Closed union `BidderStrikeReason` in `src/common/bidder-strike-reason.ts` with a guard. Counts and day numbers stay plain numbers. Casts to brands only in `*.db.ts`.

### D9 Module layout

- `src/bidders/bidder-strike.policy.ts` (pure): `decideBan`, `isBidderBanned`, `activeSince`.
- `src/bidders/bidder-strike.config.ts`: injectable reading the four env vars (like `BidderTokenConfig`).
- `src/bidders/bidder-strike-recorder.db.ts`: recorder free function.
- `src/bidders/bidder-strike.db.ts`: list, summary, count queries.
- `src/bidders/usecases/reverse-bidder-strike/`, `ban-bidder/`, `unban-bidder/`: usecase + usecase db + module (branching: CAS, lift rule, not-banned).
- `src/bidders/staff-bidder-strike.controller.ts`, delegates on `BidderService` (or a new `BidderStrikeService` if `BidderService` grows past clarity; decide in the plan, default new service `bidder-strike.service.ts`).
- Edits: `place-bid.usecase.ts` + `.usecase.db.ts` (enforcement), `runner-up-fallback.ts` + `settle-auctions.usecase.db.ts` + `settle-auctions.usecase.ts` + `resolve-payment-actions.usecase.ts` (strike reason threaded), `resolve-dispute.usecase.db.ts` (`uphold`), `env.validation.ts`.
- Module cycles: recorder is a function imported by usecase dbs in `auctions` and `disputes`, so no module dependency cycle (same trick as athlete recorder). The injectable `BidderStrikeConfig` is provided where a usecase db needs the policy; `AuctionsModule` and `DisputesModule` import a tiny `BidderStrikeConfigModule` exporting it.

Hexagonal: services and usecases import no ORM; `.db.ts` only. `npm run lint:arch` enforces.

## 5. Error codes

`bidder_banned` (403, bid time), `bidder_not_found` (404), `bidder_strike_not_found` (404), `bidder_strike_already_reversed` (409), `bidder_not_banned` (409), `bidder_strike_id_invalid`. Log detail at the throw site with the class `Logger`.

## 6. Testing

- Pure: `decideBan` boundaries (count 2, 3, 4, 5, 6; active temp ban not re-set; permanent not downgraded; expired temp ban re-bans), `isBidderBanned` (null, future expiry, past expiry, permanent), expiry cutoff, reason guard, id constructor, env validation (permanent <= temporary rejected).
- Recorder unit (Prisma mocked): locks first, insert shape, replay no-op, ban decisions applied, no ban write when unchanged.
- Recorder and reverse usecase integration (throwaway Postgres): two concurrent strikes at count 2 ban once; unique index blocks a duplicate; expired strikes not counted; reversal lifts a `strike_limit` ban.
- Place-bid: banned temporary, banned permanent, ban expired (allowed), not banned; asserts no Stripe hold requested when banned.
- Settlement: `handOver` and `markPaymentFailed` record the strike in the same tx, roll back together, no strike when `strikeReason` absent; SCA lapse and stuck-settlement pass none.
- Dispute: `uphold` records `dispute_lost` for `raisedBy`; `refund` records nothing for the bidder.
- Staff controller specs: guard, audit metadata (coverage spec passes), 204s, error mapping.
- Nested `describe('when ...')` per branch; `it` titles state the outcome only.

## 7. Migration and deploy

Hand-written SQL `20270101100000_add_bidder_strikes` (new table, three columns, indexes). No backfill: no historical bidder strikes exist, and retroactively striking past failures is not done (decision D10.9). Env vars all have defaults, so no deploy config change is required. Runbook section added to `docs/runbooks/strikes-and-bans.md`: thresholds, how to read a bidder's status, manual ban/unban curl examples, the evasion limitation.

## 8. Size and split

About 1,900 lines with tests and docs, over the 800 cap. Six backend slices plus docs, all one layer (backend), dependency-ordered (split table at the top of the plan). No web slice.

## 9. Follow-up tickets (not footnotes)

- F1 (HYR-133) Ban notice email to the bidder (`bidder_banned` notification) and ban block on the bidder portal.
- F2 Return `ban_expires_at` (or permanent flag) in the `bidder_banned` error body.
- F3 Strike on Stripe chargeback lost (`ChargeDisputeHandler` resolves auction to bidder; heavier reason, maybe permanent immediately).
- F4 Handle a banned bidder's in-flight `LEADING` bids (withdraw, release hold).
- F5 Ban-evasion defence: block by card fingerprint or Stripe customer.
- F6 Staff bidder lookup by email (needed by HYR-112 UI).
- From the ticket, untouched here, each now tracked: HYR-134 Redis throttler, HYR-135 bid-velocity and card-testing limits, HYR-136 void a banned athlete's auctions, HYR-137 Turnstile, HYR-138 card-fingerprint ban-evasion defence (F5). HYR-133 ban email (F1). HYR-112: staff web UI.

## 10. Decisions made on judgment (for the coordinator to overrule)

1. Strike and ban attach to `Bidder.id` (email-keyed); evasion by new email is a known gap (D1).
2. Triggers: `payment_failed`, `dispute_lost` (`UPHOLD`). Not counted: staff force-fail, abandoned SCA, `REFUND`, open disputes, bid-time declines (D2).
3. Lost chargebacks excluded from this ticket (follow-up F3) because the handler is log-only and needs its own identity lookup and severity decision.
4. Thresholds and decay in section 3 (3 -> 14 days, 5 -> permanent, 180-day expiry), env-configurable with boot validation.
5. All strikes weigh 1.
6. No stored strike count; computed on read because strikes expire.
7. Lazy temp-ban expiry, no cleanup job (D3).
8. Enforcement in `cardedBidder`, before hold authorization; a single pre-check, not repeated under the auction lock (D5).
9. No backfill of past failures.
10. Unban keeps strikes; reversal lifts only a `strike_limit` ban and only when the count falls below the temporary threshold; manual ban overwrites any existing ban (D6).
11. Staff API has no role split, consistent with HYR-29.
12. No ban email, no error-body expiry in this ticket (F1, F2).

## 11. Open questions for the user

- Q1 Thresholds and expiry: are 3 / 5 / 14 days / 180 days right, or stricter at launch (for example 2 / 4)?
- Q2 (resolved: yes) A rejected dispute (`UPHOLD`) strikes the bidder. Strikes are reversible by staff.
- Q3 (resolved: no strike) An abandoned SCA gives no strike: the bidder may never have seen the email.
- Q4 (resolved) Ship without a ban email; a banned bidder learns from the 403. Tracked as HYR-133.
