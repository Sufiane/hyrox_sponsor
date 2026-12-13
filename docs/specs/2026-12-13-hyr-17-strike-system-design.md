# HYR-17 Strike system: record strikes on failed or disputed sponsorships, 3 strikes = ban - Design

Date: 2026-12-13
Ticket: HYR-17 "Strike system: record strike on failed/disputed sponsorship, 3 strikes = ban". The ticket has no description; scope comes from the title plus what HYR-15 and HYR-19 left open. Blocked by HYR-15 (Done) and HYR-16 (Backlog, but the dispute flow shipped under HYR-19, Done). Blocks HYR-18 (trust score).
Scope: backend only. No web, no shared-package change.

Written without a live reviewer. Every decision below is marked as decided on judgment and listed in section 9 so the coordinator can overrule before the plan is built.

## 1. What exists today

- Schema: `Strike { id, athleteId, reason (free string), triggeringAuctionId?, excludedFromCount? (reserved, unused), createdAt }`, `TrustScoreEvent`, and on `Athlete`: `trustScore` (default 50), `strikeCount` (default 0), `isBanned` (default false). There is no `Bidder` strike or ban anywhere. `Strike` is athlete-only.
- Strike writer: exactly one. `ExpireProofsUsecaseDb.markExpired` inserts `Strike { reason: 'proof_missed_deadline' }` inside the `FORFEITED_FEE` transaction (HYR-15, spec E12). HYR-15 explicitly deferred any rollup, trust change or ban ("no threshold defined").
- Strike reader: `TrustService.getActiveStrikeCount` counts strikes where `excludedFromCount` is null or false. Nothing calls it. `Athlete.strikeCount` is never written, so it is always 0 today.
- Ban setter: none. Nothing ever sets `isBanned = true`.
- Ban enforcement already in place (read-only checks of `isBanned`): login, refresh, email verification (`auth.service.ts`, `email-verification-token.db.ts`), place-bid (`bid-rules.ts`, `athleteBanned` -> `auction_not_open`), submit-proof, race-result submission (two paths), public results listing filter. These were built ahead of this ticket and need no change.
- Dispute flow (HYR-19): only the bidder holding the `WON` bid raises a dispute, only from `AWAITING_PROOF` or `PROOF_APPROVED`, which sets the auction to `DISPUTED`. Staff then resolves with `REFUND` (Stripe refund, auction -> `REFUNDED`, dispute -> `RESOLVED_REFUND`) or `UPHOLD` (auction restored, dispute -> `RESOLVED_UPHELD`). HYR-19 spec section "out of scope" parked strike effects for this ticket.
- Settlement failure paths (HYR-12, 69, 74, 70, 75): every one ends in `PAYMENT_FAILED`, `PAYMENT_PENDING`, `NO_SALE` or a runner-up handover. All are about the bidder's payment, never the athlete's delivery.
- `TrustModule` exports `TrustService` (read only). `StrikeDb` and `TrustScoreEventDb` are the only data access there.

## 2. Goals and non-goals

Goals:

1. One central place that records a strike, keeps `Athlete.strikeCount` correct, and bans at the threshold, atomically with the event that caused the strike.
2. Two strike triggers: missed proof deadline (migrate the existing HYR-15 write onto the central recorder) and dispute resolved with `REFUND`.
3. 3 active strikes bans the athlete (`isBanned`), revokes their refresh tokens, and tells them by email.
4. A staff exit: list an athlete's strikes and reverse one; reversing can lift a strike-caused ban.
5. Backfill the strikes HYR-15 already wrote.

Non-goals (separate tickets, section 8): bidder strikes or bans, `trustScore` changes (HYR-18), manual staff ban/unban, banning at the access-token layer, handling of an athlete's in-flight auctions at ban time, strike expiry by age, web UI for any of this.

## 3. Decisions

### D1 Who gets the strike: the athlete only

The strike goes to the athlete who failed to deliver. The `Strike` model, `strikeCount` and `isBanned` are athlete-only, and the bidder is a guest with no account or identity beyond an email and a Stripe customer. A bidder who fails to pay has no strike model to land on. Bidder strikes need a new identity decision (ban by email? by Stripe customer? by card fingerprint?) and are a separate ticket. Nothing in settlement failure is changed by this ticket.

### D2 Triggers that count

| Trigger | Reason code | Recorded where | Counts |
|---|---|---|---|
| No acceptable proof by the (possibly extended) deadline | `proof_missed_deadline` | `ExpireProofsUsecaseDb.markExpired` tx (existing) | yes |
| Dispute resolved `REFUND` | `dispute_refunded` | `ResolveDisputeUsecaseDb.refund` tx (new) | yes |
| Dispute resolved `UPHOLD` | none | | no, the athlete is vindicated |
| Dispute raised, unresolved | none | | no, a strike needs a decision, not an allegation |
| Proof `REJECTED` by staff | none | | no, only the later expiry counts (matches HYR-15 E13) |
| Bidder payment failure, `NO_SALE`, SCA recovery failure | none | | no, not the athlete's fault (D1) |

Why `dispute_refunded` strikes by default: a `REFUND` ruling means arbitration found the sponsorship was not delivered or was misrepresented. The cost of an unfair strike is low because strikes are reversible (D6). The cost of an unstruck bad actor who fakes proof and gets approved is high.

Interaction between the two triggers: expiry only picks `AWAITING_PROOF`, a disputed auction is `DISPUTED`, and a `FORFEITED_FEE` auction is not dispute-eligible, so one auction cannot take both strikes in the normal flow. As a hard guard, at most one strike exists per auction (D4).

### D3 Threshold and ban semantics

- Threshold: 3 active strikes (`STRIKE_BAN_THRESHOLD = 3`, a code constant in `src/trust/strike-policy.ts`, not env config: changing it is a policy change that should go through review).
- Active strike = `excludedFromCount` is null or false (the definition `StrikeDb.countActiveByAthlete` already uses).
- Strikes do not expire with age. Age-based decay is a policy question for the trust-score work.
- "Ban" means `Athlete.isBanned = true`, nothing more. That flag is already enforced everywhere in section 1. The recorder additionally sets `bannedAt`, `banReason = 'strike_limit'` and revokes all refresh tokens in the same transaction so an existing session dies at the next refresh.
- A banned athlete keeps their data. No account deletion.
- Strikes keep being recorded after a ban (audit trail). Ban is idempotent: `bannedAt` is set only on the transition.

### D4 The recorder (atomic, race-safe, idempotent)

One function, `recordStrike(tx, input)`, in `src/trust/strike-recorder.db.ts`, called by usecase db classes with their own transaction client. It cannot be a service because the strike must commit in the same transaction as the outcome flip (HYR-15 and HYR-19 both require that). It does, in order:

1. Lock the athlete row (`SELECT ... FOR UPDATE`). Without this, two concurrent strikes for the same athlete each count one fewer than the truth under READ COMMITTED and neither bans at the threshold. This is the same lock-select idea as HYR-39.
2. Insert the strike with `skipDuplicates`-style behaviour keyed on a new unique index on `triggering_auction_id` (Postgres allows many nulls). A replay of the same transition inserts nothing and returns `recorded: false`.
3. Count active strikes, write `Athlete.strikeCount` (the rollup).
4. If count >= threshold and the athlete is not already banned: set `isBanned`, `bannedAt`, `banReason`, revoke refresh tokens.
5. Return `{ recorded, activeCount, newlyBanned }` so the caller can notify after commit.

Pure rules (threshold check, reason union) live in `src/trust/strike-policy.ts`, unit-tested without a database. The db file holds only queries. No usecase layer is needed for recording: it is a single function with one entry shape. A usecase is warranted only for staff reversal (D6), which has branching.

### D5 Enforcement points

No new enforcement in this ticket; the flag is already read where it matters (section 1). The two known gaps are recorded as follow-ups rather than fixed here, because each changes behaviour for a different actor:

- Access tokens stay valid until the access TTL ends because `JwtAuthGuard` does not re-read `isBanned`. Refresh is blocked, so the exposure is bounded by `JWT_ACCESS_TTL_SECONDS`.
- Auctions a banned athlete already has `OPEN` or `AWAITING_PROOF` continue through close and settlement. `submit-proof` refuses banned athletes, so those auctions run to expiry and refund the bidder less the processing fee. That is unfair to the bidder. Follow-up ticket: void or fully refund a banned athlete's in-flight auctions.

### D6 Reversal

A strike is reversible by staff. Reversal sets `excludedFromCount = true`, `reversedAt`, `reversedBy` (the staff id) and keeps the row. A usecase `reverse-strike` (branching: not found, already reversed, lift ban or not):

1. Lock the athlete row.
2. CAS the strike from not-reversed to reversed. Zero rows updated -> `strike_already_reversed`.
3. Recount, write `strikeCount`.
4. If the athlete is banned with `banReason = 'strike_limit'` and the new count is below the threshold: unban (`isBanned = false`, clear `bannedAt` and `banReason`). A ban with any other `banReason` or a null reason (set by hand) is never lifted automatically.

No refund or auction side effect: reversal never touches money or auction state.

### D7 Staff API

- `GET /staff/athletes/:athleteId/strikes` returns the strike list (id, reason, auctionId, createdAt, reversedAt) plus `activeCount`, `isBanned`, `bannedAt`, `banReason`. `Cache-Control: no-store`. `StaffGuard`, no roles (HYR-29 decision).
- `POST /staff/strikes/:strikeId/reverse` returns 204. Errors: `strike_not_found` (404), `strike_already_reversed` (409).

Manual ban and unban endpoints are out of scope.

### D8 Notifications

After commit, failure-isolated, through the existing `Notifier` port:

- Ban notice to the athlete (`athlete_banned`), only when `newlyBanned`. Idempotency key `<athleteId>:athlete_banned:<bannedAt epoch>`.
- Per-strike notices already exist for expiry (`proof_expired_refund_athlete` says a strike was recorded). A dispute-refund athlete notice is not added here (HYR-19 sends none today); the ban notice covers the severe case.

### D9 Backfill of HYR-15 strikes

The migration backfills `strike_count` from existing active strike rows. It also bans athletes already at or above the threshold (`ban_reason = 'strike_limit'`). HYR-15 shipped Dec 6, so the expected number of such athletes is zero or very small; the runbook adds a pre-deploy count query so the deployer sees the number first. The new unique index on `triggering_auction_id` is safe on existing data because the HYR-15 write is guarded by an outcome CAS and produces at most one strike per auction.

### D10 Trust score boundary

No `trustScore` or `TrustScoreEvent` write here. HYR-18 owns that and will consume `strikeCount` and strike reasons. The strike row (reason, auction, time) is the contract HYR-18 reads.

## 4. Schema changes

`athletes`: add `banned_at timestamptz(3) null`, `ban_reason text null`.
`strikes`: add `reversed_at timestamptz(3) null`, `reversed_by text null` (staff id, no FK, same pattern as `Dispute.raisedBy`), unique index on `triggering_auction_id`.
Migration `20261213090000_add_strike_ban_fields`, hand-written SQL including the backfill (`UPDATE athletes SET strike_count = ...`, then the ban `UPDATE`). Prisma `schema.prisma` updated to match.

## 5. Components

- `src/common/strike-reason.ts`: closed union `'proof_missed_deadline' | 'dispute_refunded'` and a guard.
- `src/common/ids.ts`: add `StrikeId` and `strikeId()` constructor (error code `strike_id_invalid`).
- `src/trust/strike-policy.ts`: `STRIKE_BAN_THRESHOLD`, `shouldBan(activeCount)`, `BAN_REASON_STRIKE_LIMIT`.
- `src/trust/strike-recorder.db.ts`: `recordStrike(tx, input)`.
- `src/trust/staff-strike.controller.ts`, `trust.service.ts` (list delegate), `strike.db.ts` (list query, athlete summary), `usecases/reverse-strike/` (usecase + usecase db + module).
- Edits: `expire-proofs.usecase.db.ts` (`markExpired` calls the recorder, returns `{ moved, newlyBanned }`), `expire-proofs.usecase.ts` (notify ban), `resolve-dispute.usecase.db.ts` (`refund` calls the recorder; context gains `athleteId`), `resolve-dispute.usecase.ts` (notify ban), `trust.module.ts`.
- Module wiring: `TrustModule` already exists and is imported by `AppModule`. Usecase db classes import the recorder function directly (a function, not a provider), so no module cycle with `AuctionsModule` or `DisputesModule`.

Branded types: `AthleteId`, `AuctionId`, `StaffId`, new `StrikeId`. Counts stay plain numbers. Casts to brands only in the `*.db.ts` files.
Errors: `strike_not_found`, `strike_already_reversed`; log detail at the throw site.

## 6. Testing

- Pure: `strike-policy.spec.ts` (threshold boundary at 2, 3, 4), `strike-reason` guard, `strikeId` constructor.
- Recorder unit (Prisma mocked): locks athlete first, insert call shape, replay returns `recorded: false` with no rollup write, ban only on the transition, refresh tokens revoked only on ban, already banned athlete not re-banned.
- Recorder integration (throwaway Postgres): second concurrent strike for an athlete at 2 strikes ends banned exactly once (two parallel transactions); unique index blocks a second strike on one auction.
- Expiry and dispute db specs updated: strike goes through the recorder, `newlyBanned` is returned, strike and outcome flip roll back together.
- Reverse-strike usecase spec: not found, already reversed, lifts a `strike_limit` ban when below threshold, leaves a manual ban, leaves the ban when still at threshold.
- Staff controller specs: guard, 204, error mapping.
- Nested `describe('when ...')` per branch, `it` titles state the outcome only.

## 7. Size and split

About 1,850 lines with tests and docs, over the 800 cap. Five backend slices plus a docs PR. All one layer (backend). Actors: system job (expiry), staff (dispute, reversal API). Split detail and per-slice estimates are at the top of the plan.

## 8. Follow-up tickets (not footnotes)

1. Bidder strikes and bans (needs identity decision).
2. Handle a banned athlete's in-flight auctions (void or refund in full, no fee).
3. `JwtAuthGuard` ban re-check or ban-time access-token invalidation.
4. Manual staff ban and unban endpoints with reason.
5. Strike decay or expiry by age (policy, with HYR-18).
6. Web staff screen for strikes and reversal.

## 9. Decisions made on judgment (for the coordinator to overrule)

1. Strike target is the athlete only; bidder non-payment never strikes (D1).
2. Only two triggers count: missed proof deadline, dispute `REFUND` (D2). `UPHOLD`, raised-but-open disputes and rejected-then-expired-reason are not separate triggers.
3. Dispute `REFUND` strikes by default, no staff opt-out flag; reversal is the correction path (D2, D6).
4. Threshold 3 active strikes, a code constant, no age decay (D3).
5. Ban = existing `isBanned` flag plus `bannedAt`, `banReason`, refresh-token revocation; already enforced elsewhere (D3, D5).
6. Strikes recorded post-ban too; ban idempotent (D3).
7. At most one strike per auction, enforced by a unique index (D4).
8. Reversible by staff; reversal lifts only a `strike_limit` ban; manual bans never auto-lifted (D6).
9. Backfill HYR-15 strikes and ban athletes already at 3 in the migration (D9).
10. No trust-score writes, no bidder work, no in-flight-auction handling, no access-token re-check (D5, D10).
11. Ban notice email only; no new per-strike email for disputes (D8).
12. Recorder is a free function taking a transaction client, not an injected provider, because the strike must share the caller's transaction (D4).
