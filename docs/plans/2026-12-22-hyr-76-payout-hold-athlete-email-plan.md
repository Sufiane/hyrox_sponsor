# HYR-76 Payout-Hold Athlete Email Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. TDD: failing test, minimal code, pass, stage. Do not commit; stage and stop for `/crit` (user rule). Conventional commits when the user approves committing (`feat(auctions): ...`).

**Goal:** When the HYR-57 payout gate holds a verified race entry's auctions, email the athlete once with a link to `/account/payouts`.

**Architecture:** New `NotifyHeldAuctionsUsecase` (own db, notifier, module) run as a guarded phase right after the open step in `AuctionService.materializeThenOpen`. Dedupe via a new nullable `RaceEntry.payoutHoldNotifiedAt` claimed with a compare-and-set before sending (at-most-once, precedent `proofReminderSentAt`). Reuses the `Notifier` port, so logging adapter and Resend adapter both work with no change.

**Tech Stack:** NestJS, Prisma 6, Vitest, vitest-mock-extended, Postgres (int specs on port 5435).

**Spec:** `docs/specs/2026-12-22-hyr-76-payout-hold-athlete-email-design.md` (decisions 3.1 to 3.9).

## Global Constraints

- Hexagonal split: `*.usecase.ts` and `*-notifier.ts` never import Prisma; only `notify-held-auctions.usecase.db.ts` does.
- Explicit return types on every function; no single-letter names; no inline `if`; blank line before `if`/`for`/`return`/`throw`; numeric separators on 5+ digit literals; no `!!`; no barrel files; `readonly` constructor params; no comments unless the why is non-obvious.
- Tests: nested `describe` per condition (`when ...`), short `it` titles stating the outcome only.
- No new dependency. No new env var. No new HTTP endpoint or error code.
- Notification kind string is exactly `auction_waiting_for_payouts`; deep link is exactly `${WEB_BASE_URL}/account/payouts`; idempotency key is exactly `${raceEntryId}:auction_waiting_for_payouts`.
- Branded casts only inside `notify-held-auctions.usecase.db.ts`, via `athleteId`, `raceEntryId` (from `src/common/ids.ts`) and `normalizeEmail` (`src/common/email.ts`).

## Ticket split (PR budget: 800 lines max)

Total estimate about 520 lines (code about 230, tests about 270, migration about 5, docs about 15). Backend only, athlete actor only: one PR under the cap.

| Option | Slices | Lines | Use when |
|---|---|---|---|
| Default | One PR | about 520 | Recommended |
| Optional split | S1: schema + kind + message + notifier (Tasks 1 to 3, about 190). S2: db + usecase + wiring (Tasks 4 to 6, about 330, depends on S1) | Reviewer wants smaller diffs | Only if asked |

Follow-ups (own tickets, not footnotes): last-chance email near `closeAt`; HYR-57 F2 (payout-blocked reminders), F5 (held metric), F7 (pre-open nudge), F9 (predicate consolidation).

Backend and frontend: backend-only. No web work, no contract change.

## File structure

| File | Responsibility |
|---|---|
| `prisma/schema.prisma`, `prisma/migrations/20261222100000_add_race_entry_payout_hold_notified_at/migration.sql` | New column |
| `src/notifications/notifier.ts` | Add `NotificationKind` member |
| `src/auctions/usecases/notify-held-auctions/held-auctions-messages.ts` | Pure message builder |
| `.../held-auctions-notifier.ts` | `Notifier` wrapper, swallows failures |
| `.../notify-held-auctions.usecase.db.ts` | `findHeld`, `claim` (only Prisma importer) |
| `.../notify-held-auctions.usecase.ts` | Paging, claim, notify, count |
| `.../notify-held-auctions.module.ts` | DI wiring |
| `src/auctions/auction.service.ts`, `auctions.module.ts`, `auction-scheduler.task.ts` | Phase wiring, `heldNotified` total, log line |

---

## Task 1: Schema column and notification kind

**Files:**
- Modify: `prisma/schema.prisma` (model `RaceEntry`)
- Create: `prisma/migrations/20261222100000_add_race_entry_payout_hold_notified_at/migration.sql`
- Modify: `src/notifications/notifier.ts`

- [ ] **Step 1:** In `RaceEntry` add after `verifiedBy`:

```prisma
  payoutHoldNotifiedAt        DateTime?                   @map("payout_hold_notified_at") @db.Timestamptz(3)
```

- [ ] **Step 2:** Create the migration (hand-written to match `prisma migrate diff` output):

```sql
-- AlterTable
ALTER TABLE "race_entries" ADD COLUMN "payout_hold_notified_at" TIMESTAMPTZ(3);
```

- [ ] **Step 3:** Run `npx prisma migrate dev` against the throwaway DB (port 5435) and `npx prisma generate`. Expected: migration applies, no drift reported (`npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <shadow>` empty).
- [ ] **Step 4:** In `src/notifications/notifier.ts` add `| 'auction_waiting_for_payouts'` to `NotificationKind` (before `athlete_banned`). Run `npx tsc --noEmit`, expect pass. Stage.

**Interfaces:** Produces `RaceEntry.payoutHoldNotifiedAt: Date | null` and the kind `'auction_waiting_for_payouts'`.
Est: about 10 lines.

## Task 2: Message builder

**Files:**
- Create: `src/auctions/usecases/notify-held-auctions/held-auctions-messages.ts`
- Test: `src/auctions/usecases/notify-held-auctions/held-auctions-messages.spec.ts`

**Interfaces:**
- Produces:

```ts
export type HeldAuctionsContext = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  webBaseUrl: string;
};
export function auctionsHeldForPayoutsMessage(context: HeldAuctionsContext): OutboundMessage;
```

- [ ] **Step 1: Failing test**

```ts
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { auctionsHeldForPayoutsMessage } from './held-auctions-messages';

const context = {
  raceEntryId: raceEntryId('entry-1'),
  raceName: 'Hyrox London',
  athleteName: 'Alex Runner',
  athleteEmail: normalizeEmail('alex@example.com'),
  webBaseUrl: 'http://localhost:5173',
};

describe('auctionsHeldForPayoutsMessage', () => {
  it('uses the hold notification kind and recipient', () => {
    const message = auctionsHeldForPayoutsMessage(context);

    expect(message.kind).toBe('auction_waiting_for_payouts');
    expect(message.to).toBe('alex@example.com');
  });

  it('names the race in the subject', () => {
    expect(auctionsHeldForPayoutsMessage(context).subject).toBe(
      'Set up payouts so your Hyrox London auctions can open',
    );
  });

  it('links to the payouts page and carries the reference', () => {
    const { text } = auctionsHeldForPayoutsMessage(context);

    expect(text).toContain('http://localhost:5173/account/payouts');
    expect(text).toContain('Reference: entry-1');
  });

  it('keys idempotency on the race entry', () => {
    expect(auctionsHeldForPayoutsMessage(context).idempotencyKey).toBe('entry-1:auction_waiting_for_payouts');
  });
});
```

- [ ] **Step 2:** `npx vitest run src/auctions/usecases/notify-held-auctions/held-auctions-messages.spec.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement**

```ts
import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { OutboundMessage } from '../../../notifications/notifier';

export type HeldAuctionsContext = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  webBaseUrl: string;
};

export function auctionsHeldForPayoutsMessage(context: HeldAuctionsContext): OutboundMessage {
  const paragraphs = [
    `Hi ${context.athleteName}, your entry for ${context.raceName} is verified, but your auctions have not opened because payouts are not set up yet.`,
    `Finish your payout setup and your auctions open automatically, as long as the auction window has not ended.`,
    `Set up payouts here: ${context.webBaseUrl}/account/payouts`,
  ];

  return {
    kind: 'auction_waiting_for_payouts',
    to: context.athleteEmail,
    subject: `Set up payouts so your ${context.raceName} auctions can open`,
    text: [...paragraphs, `Reference: ${context.raceEntryId}`].join('\n\n'),
    idempotencyKey: `${context.raceEntryId}:auction_waiting_for_payouts`,
  };
}
```

- [ ] **Step 4:** Re-run, expect PASS. Stage.
Est: about 80 lines.

## Task 3: Notifier wrapper

**Files:**
- Create: `src/auctions/usecases/notify-held-auctions/held-auctions-notifier.ts`
- Test: `src/auctions/usecases/notify-held-auctions/held-auctions-notifier.spec.ts`

**Interfaces:**
- Consumes: Task 2 builder.
- Produces:

```ts
export type HeldTarget = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athlete: { athleteId: AthleteId; name: string; email: NormalizedEmail };
};
export class HeldAuctionsNotifier { notifyHeld(target: HeldTarget): Promise<void> }
```

`HeldTarget` is declared in this file and imported by the db and usecase files (db imports the type, not vice versa, to keep the notifier ORM free).

- [ ] **Step 1: Failing test** (pattern copied from `expire-notifier.spec.ts`: `ConfigService` stub returning `WEB_BASE_URL`, `mockDeep<Notifier>()`, `vi.spyOn(Logger.prototype, 'warn')`).

```ts
describe('HeldAuctionsNotifier', () => {
  describe('when the send succeeds', () => {
    it('sends the hold message with the payouts link', async () => {
      await heldNotifier.notifyHeld(target());

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'auction_waiting_for_payouts',
          to: 'alex@example.com',
          text: expect.stringContaining('http://localhost:5173/account/payouts'),
        }),
      );
    });
  });

  describe('when the send throws', () => {
    beforeEach(() => notifier.send.mockRejectedValue(new Error('provider down')));

    it('swallows the error and logs a warning without the address', async () => {
      await expect(heldNotifier.notifyHeld(target())).resolves.toBeUndefined();

      expect(warn).toHaveBeenCalledWith('Race entry entry-1 hold notification skipped: Error');
    });
  });
});
```

(`target()` builds a `HeldTarget` with ids `entry-1`, `athlete-1`, name `Alex Runner`, email `alex@example.com`, race `Hyrox London`.)

- [ ] **Step 2:** Run the spec, expect FAIL (module missing).
- [ ] **Step 3: Implement**

```ts
@Injectable()
export class HeldAuctionsNotifier {
  private readonly logger = new Logger(HeldAuctionsNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notifyHeld(target: HeldTarget): Promise<void> {
    try {
      await this.notifier.send(
        auctionsHeldForPayoutsMessage({
          raceEntryId: target.raceEntryId,
          raceName: target.raceName,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }),
        }),
      );
    } catch (error) {
      this.logger.warn(`Race entry ${target.raceEntryId} hold notification skipped: ${errorClass(error)}`);
    }
  }
}
```

with local `errorClass(error: unknown): string` identical to `expire-notifier.ts`.

- [ ] **Step 4:** Re-run, expect PASS. Stage.
Est: about 90 lines.

## Task 4: Db (query and claim) with unit and integration specs

**Files:**
- Create: `src/auctions/usecases/notify-held-auctions/notify-held-auctions.usecase.db.ts`
- Test: `.../notify-held-auctions.usecase.db.spec.ts` (unit, Prisma mocked)
- Test: `.../notify-held-auctions.usecase.db.int.spec.ts` (throwaway Postgres; copy the setup/teardown of `open-auctions.usecase.db.int.spec.ts`)
- Modify: `src/testing/fixture-utilities.ts` only if `createPayoutReadyAthlete` from HYR-57 is missing (it should exist on this stack; check first).

**Interfaces:**
- Consumes: `HeldTarget` (Task 3), `PrismaService`, `processInBatches` cursor type `RaceEntryId`.
- Produces:

```ts
findHeld(now: Date, after: RaceEntryId | null, limit: number): Promise<HeldTarget[]>
claim(raceEntryId: RaceEntryId, now: Date): Promise<boolean>
```

- [ ] **Step 1: Failing unit spec.** Assert `findHeld` calls `prisma.raceEntry.findMany` with exactly:

```ts
where: {
  verificationStatus: 'VERIFIED',
  payoutHoldNotifiedAt: null,
  athlete: {
    isBanned: false,
    emailVerifiedAt: { not: null },
    OR: [
      { stripeConnectAccountId: null },
      { stripeConnectDetailsSubmitted: false },
      { stripeConnectPayoutsEnabled: false },
    ],
  },
  auctions: { some: { status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } } },
  ...(after === null ? {} : { id: { gt: after } }),
},
select: { id: true, race: { select: { name: true } }, athlete: { select: { id: true, name: true, email: true } } },
orderBy: { id: 'asc' },
take: limit,
```

Cases: `when after is null` (no `id` filter), `when after is set` (`id: { gt: after }`), mapping to branded `HeldTarget`. For `claim`: `updateMany({ where: { id, payoutHoldNotifiedAt: null }, data: { payoutHoldNotifiedAt: now } })`; returns `true` when `count === 1`, `false` when `0`.

- [ ] **Step 2:** Run unit spec, expect FAIL.
- [ ] **Step 3: Implement**

```ts
const NOT_PAYOUT_READY = [
  { stripeConnectAccountId: null },
  { stripeConnectDetailsSubmitted: false },
  { stripeConnectPayoutsEnabled: false },
];

@Injectable()
export class NotifyHeldAuctionsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findHeld(now: Date, after: RaceEntryId | null, limit: number): Promise<HeldTarget[]> {
    const entries = await this.prisma.raceEntry.findMany({
      where: {
        verificationStatus: 'VERIFIED',
        payoutHoldNotifiedAt: null,
        athlete: { isBanned: false, emailVerifiedAt: { not: null }, OR: NOT_PAYOUT_READY },
        auctions: { some: { status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } } },
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: { id: true, race: { select: { name: true } }, athlete: { select: { id: true, name: true, email: true } } },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return entries.map((entry) => ({
      raceEntryId: toRaceEntryId(entry.id),
      raceName: entry.race.name,
      athlete: { athleteId: toAthleteId(entry.athlete.id), name: entry.athlete.name, email: normalizeEmail(entry.athlete.email) },
    }));
  }

  async claim(raceEntryId: RaceEntryId, now: Date): Promise<boolean> {
    const claimed = await this.prisma.raceEntry.updateMany({
      where: { id: raceEntryId, payoutHoldNotifiedAt: null },
      data: { payoutHoldNotifiedAt: now },
    });

    return claimed.count === 1;
  }
}
```

(Match the unit spec's expected `where` key order irrelevant; use `toHaveBeenCalledWith` object equality.)

- [ ] **Step 4:** Unit spec PASS.
- [ ] **Step 5: Integration spec.** Seed via fixtures (`createAthlete` with `emailVerifiedAt: new Date()`, `createRaceEntry`, `createAuction` with `status: 'SCHEDULED'`, `openAt` past, `closeAt` future). Cases, each a `describe`:
  - `when athlete connect status is NOT_STARTED, INCOMPLETE or RESTRICTED` (use `it.each`): entry returned.
  - `when athlete is READY`: not returned.
  - Equivalence: for each of the four status inputs, `findHeld` returns the entry iff `connectStatus(athleteColumns) !== 'READY'` (import `connectStatus` from `src/connect/connect-status.ts`).
  - `when email is unverified`: not returned. `when athlete is banned`: not returned. `when entry is PENDING`: not returned. `when closeAt has passed`: not returned. `when auctions are OPEN`: not returned. `when payoutHoldNotifiedAt is set`: not returned.
  - Paging: three held entries, `limit 2` then `after` the second id returns the third.
  - `claim`: first call `true` and column set to `now`, second call `false`.
- [ ] **Step 6:** `npx vitest run -c <int config> src/auctions/usecases/notify-held-auctions/notify-held-auctions.usecase.db.int.spec.ts` (use the same command the repo's int specs use, see `package.json` `test:int`). Expect PASS. Stage.
Est: about 200 lines (about 55 code, 145 tests).

## Task 5: Usecase

**Files:**
- Create: `.../notify-held-auctions.usecase.ts`
- Test: `.../notify-held-auctions.usecase.spec.ts`

**Interfaces:**
- Consumes: db (Task 4), `HeldAuctionsNotifier` (Task 3), `processInBatches`, `BATCH_SIZE` from `src/auctions/process-in-batches.ts`.
- Produces: `NotifyHeldAuctionsUsecase.execute(now: Date): Promise<number>`.

- [ ] **Step 1: Failing spec** (db and notifier via `mockDeep`). Describes:
  - `when a held entry is claimed`: `notifyHeld` called once with the target, result is `1`.
  - `when the claim is lost to another tick`: `notifyHeld` not called, result `0`.
  - `when the claim throws for one entry`: next entry still processed, result counts only the successful one, error logged via `Logger.prototype.error`.
  - `when no entry is held`: result `0`, `claim` not called.
  - `when results span two pages`: `findHeld` mock returns `BATCH_SIZE` targets then 1, second call receives the last `raceEntryId` as `after`; result `BATCH_SIZE + 1`.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3: Implement**

```ts
@Injectable()
export class NotifyHeldAuctionsUsecase {
  private readonly logger = new Logger(NotifyHeldAuctionsUsecase.name);

  constructor(
    private readonly db: NotifyHeldAuctionsUsecaseDb,
    private readonly notifier: HeldAuctionsNotifier,
  ) {}

  async execute(now: Date): Promise<number> {
    let notified = 0;

    await processInBatches<HeldTarget, RaceEntryId>(
      (after, limit) => this.db.findHeld(now, after, limit),
      (target) => target.raceEntryId,
      async (page) => {
        for (const target of page) {
          notified += await this.notifyOne(target, now);
        }
      },
    );

    return notified;
  }

  private async notifyOne(target: HeldTarget, now: Date): Promise<number> {
    try {
      if (!(await this.db.claim(target.raceEntryId, now))) {
        return 0;
      }

      await this.notifier.notifyHeld(target);

      return 1;
    } catch (error) {
      this.logger.error(
        `Race entry ${target.raceEntryId} hold notification deferred: ${error instanceof Error ? error.message : String(error)}`,
      );

      return 0;
    }
  }
}
```

Note for the implementer: a claimed entry is always counted even if the notifier swallowed a send failure (at-most-once, spec 3.6).

- [ ] **Step 4:** Spec PASS. Stage.
Est: about 100 lines.

## Task 6: Module and tick wiring

**Files:**
- Create: `.../notify-held-auctions.module.ts`
- Modify: `src/auctions/auctions.module.ts` (import the module)
- Modify: `src/auctions/auction.service.ts` (inject usecase, phase, `heldNotified`)
- Modify: `src/auctions/auction-scheduler.task.ts` (log line)
- Test: `src/auctions/auction.service.spec.ts`, `src/auctions/auction-scheduler.task.spec.ts`

**Interfaces:**
- Consumes: `NotifyHeldAuctionsUsecase.execute` (Task 5).
- Produces: `LifecycleTickResult.heldNotified: number`.

- [ ] **Step 1: Module**

```ts
@Module({
  imports: [NotificationsModule],
  providers: [NotifyHeldAuctionsUsecase, NotifyHeldAuctionsUsecaseDb, HeldAuctionsNotifier],
  exports: [NotifyHeldAuctionsUsecase],
})
export class NotifyHeldAuctionsModule {}
```

Add `NotifyHeldAuctionsModule` to `AuctionsModule.imports` (after `OpenAuctionsModule`). Check `ConfigService` is globally available (it is for `ExpireProofsModule`, which does not import `ConfigModule`).

- [ ] **Step 2: Failing service spec cases** in `auction.service.spec.ts`, nested under `runLifecycleTick`:
  - `when the open phase finishes`: the notify usecase is called with `now` after `openAuctions.execute` (assert call order via `mock.invocationCallOrder`), and `heldNotified` equals its resolved value.
  - `when the notify phase throws`: tick still resolves, `heldNotified` is `0`, other totals unaffected.
  Update the existing result-shape assertions (`toEqual`) to include `heldNotified: 0`. Scheduler spec: log line contains `heldNotified=<n>`.
- [ ] **Step 3:** Run both specs, expect FAIL.
- [ ] **Step 4: Implement.** In `AuctionService`: constructor param `private readonly notifyHeldAuctions: NotifyHeldAuctionsUsecase`; extend `LifecycleTickResult` with `heldNotified: number`; change `materializeThenOpen` to return `{ materialized, opened, heldNotified }` with

```ts
const heldNotified = await this.guarded('notify_held', () => this.notifyHeldAuctions.execute(now), 0);
```

after the open call, and add `heldNotified: creation.heldNotified` to the tick result. In `AuctionSchedulerTask` append ` heldNotified=${result.heldNotified}` to the log line.
- [ ] **Step 5:** Run `npx vitest run src/auctions` (unit), `npx tsc --noEmit`, `npm run lint`. Expect all green. Stage.
- [ ] **Step 6: Tick-level integration spec** `src/auctions/usecases/notify-held-auctions/hold-then-open.int.spec.ts` (pattern: `close-then-settle.int.spec.ts`, recording `Notifier` stub): seed a held entry; `runLifecycleTick` once sends one message; second tick sends none; set the three Connect columns and tick, auctions are `OPEN` and still no new message. Run with the int command. Stage.
Est: about 120 lines.

## Task 7: Docs touch-up

**Files:**
- Modify: `docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md` section 10: mark F1 as `shipped in HYR-76 (see its spec)`.
- Modify: `docs/runbooks/payment-job-alerts.md` only if it lists tick log fields (add `heldNotified`); skip otherwise.

- [ ] Step 1: Make the edits. Step 2: stage. Stop and tell the user the work is staged and they can run `/crit`.
Est: about 10 lines.

## Self-review against the spec

- 3.1 per-entry dedupe: Tasks 1, 4 (column, claim). 3.2 separate usecase after open: Tasks 5, 6. 3.3 verified email, banned excluded, join: Task 4 query. 3.4 held definition, flag never cleared: Task 4 query plus int cases. 3.5 loop cost, paged: Tasks 4, 5. 3.6 claim then send: Tasks 4, 5. 3.7 message content, link: Task 2. 3.8 migration: Task 1. 3.9 scope fence: nothing beyond the listed files. Manual QA from spec section 6: run after Task 6 with the HYR-57 seed; not a code task.
- Type consistency: `HeldTarget` (Task 3) used by Tasks 4 and 5; `RaceEntryId` cursor in Tasks 4 and 5; `heldNotified` in Task 6 only.
- Open design questions to confirm before building are listed in spec section 9.
