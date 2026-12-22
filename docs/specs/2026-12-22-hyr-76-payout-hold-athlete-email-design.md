# HYR-76: Email the athlete when auctions are held by the payout gate - Design Spec

Status: PROPOSED. No interactive Q&A was available, so every open question was resolved by planner judgment. Each decision is in section 3 with its reasoning so it can be confirmed or overturned. Nothing is implemented.
Ticket: HYR-76 "feat(auctions): email athlete when auctions are held by payout gate" (follow-up F1 of HYR-57).
Date: 2026-12-22.
Plan: `docs/plans/2026-12-22-hyr-76-payout-hold-athlete-email-plan.md`.
Related: HYR-57 (`docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md`, section 10 F1), HYR-8 (scheduler), HYR-68 (notification port), HYR-15 (`proofReminderSentAt` claim precedent), HYR-55 (readiness freshness).

## 1. Context (verified in the repo)

- HYR-57 gates `SCHEDULED -> OPEN` in `OpenAuctionsUsecaseDb` via `OPENABLE_ENTRY = { verificationStatus: 'VERIFIED', athlete: PAYOUT_READY_ATHLETE }` (`src/connect/payout-ready-athlete.ts`). A held auction is simply `SCHEDULED` with `openAt <= now < closeAt` for an athlete who is not ready. Nothing records or announces the hold, so the athlete only learns from the `/account/payouts` banner if they visit.
- Notification port: `Notifier.send(OutboundMessage)` with `kind: NotificationKind`, `to`, `subject`, `text`, `idempotencyKey` (`src/notifications/notifier.ts`). Adapters: logging (default) and Resend (sends `Idempotency-Key` header). Message builders are pure functions in `*-messages.ts`, sends are wrapped by a `*Notifier` that swallows and logs failures (`ExpireNotifier`).
- Closest precedent is the proof deadline reminder (HYR-15): `Auction.proofReminderSentAt`, `claimReminder` is a compare-and-set `updateMany` on `proofReminderSentAt: null`, the email is sent only after the claim wins. That is at-most-once: a crash between claim and send loses the email, which the project accepts for notifications (HYR-68).
- The lifecycle tick (`AuctionService.runLifecycleTick`) runs `materializeThenOpen` first, then in parallel the close/settle/resolve/payout/expiry phases. Each phase is wrapped in `guarded(...)` so one failing phase cannot stop the others. Totals are logged by `AuctionSchedulerTask`.
- `Athlete` has `email`, `name`, `emailVerifiedAt`, `isBanned` and the three Connect columns. `RaceEntry` has `athleteId`, `race.name`, `verificationStatus`, nine `Auction` rows with the same `openAt` and `closeAt`.
- `WEB_BASE_URL` (no trailing slash, validated) is already used to build `/account/proofs` links.

## 2. Problem

HYR-57 holds auctions silently. The athlete should hear once, by email, why their auctions did not open and where to fix it (`/account/payouts`), without being spammed per tick, per zone or per readiness flap.

## 3. Decisions

### 3.1 Q1: Dedupe granularity. Recommendation: once per race entry

Options:

| Option | Behaviour | Verdict |
|---|---|---|
| Per auction | Nine emails per entry (one per zone) | Rejected: spam for one root cause |
| Per athlete, forever | One email ever | Rejected: a second race entry weeks later is held again and gets no explanation |
| Per race entry | One email per verified entry that gets held | Chosen. Matches the unit that is actually held (all nine zones share the athlete and entry), and a new race is a new reason to tell them |

Storage: new nullable column `race_entries.payout_hold_notified_at` (`RaceEntry.payoutHoldNotifiedAt`, `timestamptz(3)`). It is the dedupe state and also a staff-visible audit of "athlete was told at T". Resend `idempotencyKey` is `${raceEntryId}:auction_waiting_for_payouts` as a second line of defence when the provider is Resend.

### 3.2 Q2: Detect where? Recommendation: a new phase in the tick, separate usecase, not inside `OpenAuctionsUsecase`

`OpenAuctionsUsecase` only ever sees openable rows (the gate is in its query), so it cannot see held ones without a second query and a mixed responsibility. A new usecase `NotifyHeldAuctionsUsecase` (folder `src/auctions/usecases/notify-held-auctions/`, own `*.usecase.db.ts`, own `*.module.ts`, same shape as `ExpireProofsModule`) is run by `AuctionService.materializeThenOpen` right after the open step, `guarded('notify_held', ...)`. Running after open means an athlete who just became ready (their auctions opened this tick) is already excluded by the predicate and is never emailed. A usecase is warranted here because it has a query, a claim and a notifier, which is more than a passthrough, and it keeps the open path (money-adjacent, hardened) untouched.

### 3.3 Q3: Recipient lookup. Recommendation: join athlete in the same query, require verified email

The query selects `athlete.name`, `athlete.email` and `race.name` in one `findMany` (no N+1). Eligibility requires `athlete.emailVerifiedAt != null`: sending operational mail to an address nobody has proven is the same problem HYR-14 avoids for payouts, and verified is needed anyway before payout. An athlete with an unverified email never matches the query, so the flag is never claimed; they match, and are emailed, on the first tick after verifying if still held. Banned athletes are excluded (they have their own ban notice, and a payout nudge is wrong).

### 3.4 Q4: What counts as held, and what if the athlete becomes ready then regresses? Recommendation: held = verified entry, not payout-ready, not banned, at least one `SCHEDULED` auction with `openAt <= now < closeAt`; the flag is never cleared

- Ready before the tick: auctions open in the open phase, entry is no longer held, no email.
- Held, emailed, then ready: auctions open, flag stays set. Nothing further is sent. Correct.
- Ready, auctions open, regress later: auctions are `OPEN`, not `SCHEDULED`, so the hold query never matches. No "held" email. (Payout-stuck mail is HYR-57 F2, out of scope.)
- Held, emailed, ready, regress before the open tick ran: possible only within one tick; the flag is set so no second email. Acceptable.
- Never clearing the flag means at most one hold email per entry for its whole life, even through flapping. Resetting on ready would re-email a flapping athlete, which is the spam we are avoiding. YAGNI.

"Not payout-ready" is expressed in the db file as `athlete: { isBanned: false, emailVerifiedAt: { not: null }, OR: [{ stripeConnectAccountId: null }, { stripeConnectDetailsSubmitted: false }, { stripeConnectPayoutsEnabled: false }] }`. It is the exact complement of `PAYOUT_READY_ATHLETE` on the Connect fields. Equivalence with `connectStatus(...) !== 'READY'` is proven by an integration spec over all four statuses, the same technique HYR-57 uses.

### 3.5 Q5: Scheduler loop cost. Recommendation: query from `race_entries` with `payoutHoldNotifiedAt: null`, paged, no new index

- The query is `race_entries` filtered by `verificationStatus = VERIFIED`, `payoutHoldNotifiedAt = null`, the athlete predicate, and `auctions: { some: { status: 'SCHEDULED', openAt <= now, closeAt > now } }`. The result set shrinks monotonically: every entry that is emailed drops out for good, every entry that becomes ready drops out. Athletes with an unverified email never match the query (the predicate requires `emailVerifiedAt != null`), so they are not scanned or claimed; they enter the set on the first tick after verifying, if still held. Steady state is an empty set.
- Paged with the existing `processInBatches` (id cursor, `take`), same as the other phases, so memory is bounded.
- No new index: `race_entries` already has `@@index([verificationStatus, verificationSubmittedAt])` and the table is small (one row per athlete per race). The `auctions.some` is served by the existing `@@index([raceEntryId...])` through the unique `(raceEntryId, zone)` plus the `(status, openAt, closeAt)` index. Revisit only if F5 metrics show a slow tick.
- Pre-existing cost note, not introduced here: `findDue` in the open phase re-scans held auctions every tick (HYR-57). This ticket does not worsen it.

### 3.6 Q6: Delivery semantics. Recommendation: claim then send, at-most-once

Compare-and-set `updateMany({ where: { id, payoutHoldNotifiedAt: null }, data: { payoutHoldNotifiedAt: now } })`, send only if `count === 1`. Two overlapping ticks cannot double-send. If `send` throws, the notifier swallows and logs (same as `ExpireNotifier`); the flag stays set so the athlete is not retried. Rationale: identical to the proof reminder, a missed hold email is recoverable (the banner and `/account/payouts` still exist), a duplicate is the failure we are designing against. Alternative (send then set) would give at-least-once but duplicates on a crash and on overlapping ticks. Rejected.

### 3.7 Q7: Content and deep link. Recommendation: one plain-text message, link `${WEB_BASE_URL}/account/payouts`

Kind `auction_waiting_for_payouts`. Subject: `Set up payouts so your ${raceName} auctions can open`. Body: your verified entry for the race has auctions waiting; they will not open until payout setup is complete; they open automatically once it is, as long as the auction window has not ended; link; reference id (the race entry id). No amounts, no zone list, no auction ids (an entry-level mail). Copy is a placeholder like earlier notification copy and can be refined without code change beyond the builder file. No token in the link (the link needs login), so no new redaction in the logging adapter.

### 3.8 Q8: Migration. Recommendation: one additive nullable column, no backfill

`ALTER TABLE "race_entries" ADD COLUMN "payout_hold_notified_at" TIMESTAMPTZ(3);` Additive and online-safe. No backfill: entries currently held get their email on the first tick after deploy, which is the desired behaviour (they have never been told). There is no production data yet, so the blast radius is dev and QA only. Rollback: drop the column, delete the phase.

### 3.9 Q9: Scope fence

New feature or extension? Extension of HYR-57 (it is HYR-57 F1). Out of scope and not absorbed: reminder cadence (HYR-57 F2), pre-open nudge at race day -14 (F7), per-entry "held" read model (F6), bid-time guard (F4), metric/alert for held auctions (F5), real Resend template. A "second email as `closeAt` approaches" is a possible follow-up (F-new: last-chance nudge) and is not in this ticket.

## 4. Backend design

```
AuctionService.materializeThenOpen
  materialize -> open -> guarded('notify_held') -> NotifyHeldAuctionsUsecase.execute(now): Promise<number>
                                                   |- NotifyHeldAuctionsUsecaseDb.findHeld(now, after, limit)
                                                   |- NotifyHeldAuctionsUsecaseDb.claim(raceEntryId, now)
                                                   '- HeldAuctionsNotifier.notifyHeld(target) -> Notifier.send
```

- `src/notifications/notifier.ts`: add `'auction_waiting_for_payouts'` to `NotificationKind`.
- `prisma/schema.prisma` and a new migration: `RaceEntry.payoutHoldNotifiedAt`.
- `held-auctions-messages.ts`: pure `auctionsHeldForPayoutsMessage(context): OutboundMessage`.
- `held-auctions-notifier.ts`: wraps `Notifier`, reads `WEB_BASE_URL` from `ConfigService`, swallows and logs failures (`Entry ${id} hold notification skipped: ${errorClass}`).
- `notify-held-auctions.usecase.db.ts`: `findHeld` and `claim`. Only file in the folder importing Prisma. Casts to branded `RaceEntryId`, `AthleteId`, `NormalizedEmail` at this I/O boundary.
- `notify-held-auctions.usecase.ts`: `processInBatches` over `findHeld`, claim, notify, count. Per-entry try/catch so one failure does not stop the page (precedent `remindOne`). Returns the count of emails claimed.
- `notify-held-auctions.module.ts`: imports `NotificationsModule`, provides usecase, db, notifier; exports the usecase. `AuctionsModule` imports it.
- `AuctionService`: inject the usecase, add the guarded call in `materializeThenOpen`, add `heldNotified` to `LifecycleTickResult` and to the tick log line. `NO_*` default is `0`.
- Hexagonal rule: the usecase and notifier never import Prisma. Error codes: none are thrown to a caller (background job), so no new snake_case HTTP codes.

## 5. Error handling and edge cases (grill, planner-run)

| Branch | Outcome |
|---|---|
| Two ticks overlap | Claim count 0 on the loser, no second email |
| Notifier throws | Swallowed and logged, flag stays set, no retry (at-most-once) |
| Claim DB error | Caught per entry, logged, entry retried next tick (flag untouched) |
| Athlete unverified email | Never matches the query, so not claimed and not emailed; emailed on the first tick after verifying if still held |
| Athlete banned | Excluded |
| Entry not VERIFIED | Excluded (matches the open gate) |
| Held auctions already past `closeAt` (`NO_SALE` path) | Excluded by `closeAt > now`. No email after the window ended |
| Athlete ready one tick later | Auctions open; if the email already went out it simply preceded the fix |
| New race entry later | New row, new flag, new email if held |
| Resend retry of the same key | Provider dedupes on `Idempotency-Key` |
| Logging adapter in dev | Logs kind, masked address and key, as for all kinds |

## 6. Testing

- Unit (Vitest, db mocked): `held-auctions-messages.spec.ts` (kind, `to`, subject contains race name, text contains `/account/payouts` link and reference, `idempotencyKey`); `held-auctions-notifier.spec.ts` (sends built message, swallows error and logs); `notify-held-auctions.usecase.spec.ts` (claim won sends and counts, claim lost does not send, throw on one entry does not stop the next, paging through two pages); `notify-held-auctions.usecase.db.spec.ts` (where-clause shape, claim CAS shape).
- Integration (throwaway Postgres): `notify-held-auctions.usecase.db.int.spec.ts` (table over `NOT_STARTED`, `INCOMPLETE`, `RESTRICTED` returned, `READY` not returned, equivalence against `connectStatus`; unverified email not returned; banned not returned; unverified entry not returned; past `closeAt` not returned; `OPEN` auctions not returned; flag set not returned; claim returns true once then false; claim loses when the athlete became ready since the page was read). One tick-level int spec: held entry, tick once emails (recording notifier), tick twice does not, flip athlete to READY, auctions open and no further mail.
- `auction.service.spec.ts`: guarded phase runs after open, failure of the phase does not fail the tick, `heldNotified` surfaced in the result. `auction-scheduler.task.spec.ts` log line includes `heldNotified`.
- Manual QA (test mode, port 5435): HYR-57 QA seed (verified entry, past `openAt`, unready athlete with verified email), tick, observe one logged `auction_waiting_for_payouts`; tick again, none.

## 7. Size and split

Estimated about 520 lines including tests and the migration (spec and plan markdown not counted). Fits one PR under the 800 cap: single layer (backend), single actor (athlete), no web or contract change. A split is available if review prefers it (S1 schema, kind, message builder and notifier about 190; S2 usecase, db, wiring about 330, depends on S1), not required.

## 8. Risks

1. At-most-once means a provider outage on the one tick loses the email permanently for that entry. Accepted (same as HYR-68). Mitigation if it matters: F-new "re-send if `payoutHoldNotifiedAt` set but never delivered" needs delivery receipts, out of scope.
2. First tick after deploy emails every currently held athlete at once. No prod data yet, so harmless, but in a deploy with data it is a burst. Mitigation: deploy before bibs are verified at scale, or temporarily raise the page size caution; not worth a flag.
3. Predicate duplication with `connectStatus` (third copy: complement in this db file). Mitigated by the equivalence int spec; consolidation is HYR-57 F9.
4. Email says auctions will open "automatically": true only while `closeAt` is in the future. Copy hedges with "as long as the auction window has not ended".

## 9. Open questions for the coordinator and product

1. Dedupe per race entry (chosen) versus per athlete. Confirm.
2. Require verified email before sending (chosen). Confirm; alternative is send to the unverified address.
3. Never reset the flag (chosen) versus re-notify after a ready-then-regress-before-open cycle. Confirm.
4. Should a second "last chance" email go out when `closeAt` is near? Not included; new ticket if wanted.
5. Copy review. Placeholder until product signs off.
