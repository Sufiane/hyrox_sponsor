# HYR-68 Settlement Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell the winning bidder and the athlete when an auction settles as paid or as payment failed, through a notifier port with a logging adapter only.

**Architecture:** New `src/notifications/` module owns the `Notifier` port (abstract class DI token) and `LoggingNotifierAdapter`. Pure template functions build four messages. A `SettlementNotifier` in the settle-auctions usecase folder loads recipient data via the usecase's own db and sends after the settlement CAS returned `moved === true`; it never rejects, so settlement is unaffected.

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6, `vitest-mock-extended`.

**Spec:** `docs/specs/2026-12-02-hyr-68-settlement-notifications-design.md`

## Proposed ticket split (stacked PRs, backend only, no web)

| Slice | Tasks | Content | Est. lines (with tests) | Depends on |
|---|---|---|---|---|
| A | 1-2 | Port, logging adapter, module | ~150 | none |
| B | 3 | Message templates (pure) | ~260 | A (type import of `OutboundMessage` only) |
| C | 4-6 | Db context query, `SettlementNotifier`, usecase wiring, integration test | ~400 | A, B |

Total about 810 lines, over the ~800 cap as one PR, so split. Build order A, then B, then C (stacked). B only needs the `OutboundMessage` type from A, so a builder can start B against the Task 1 file while A is in review. Follow-ups (real provider, outbox, send timeout, copy review) are separate tickets listed in the spec section 10.

## Global Constraints

- Repo style from `~/.claude/CLAUDE.md`: explicit return types on every function/method; no single-letter names; braces on every `if` with the body on its own line; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; constructor params `private readonly`; no comments unless a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: `*.usecase.ts` and `settlement-notifier.ts` MUST NOT import Prisma. Only `settle-auctions.usecase.db.ts` touches the ORM (`npm run lint:arch` enforces for `*.service|usecase.ts`; keep the notifier clean as well).
- Branded types: emails are `NormalizedEmail` built with `normalizeEmail` at the db boundary; ids are `AuctionId`; money is `Cents`.
- Error/log text: snake_case codes for thrown errors; readable detail goes to the `Logger`. Never log a full email address or an error message from the notifier (class name only).
- Tests: Vitest, a nested `describe` per condition ("when ..."), short `it` titles that state only the outcome, shared setup in that `describe`'s `beforeEach`.
- No new npm dependency. No migration.
- Commits: Conventional Commits (`type(scope): lowercase imperative`), end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Per user rule, stage the work and stop for `/crit` review before committing; do not commit without the user's go-ahead. Branch name for HYR-68 is `hyr-68`, rename before pushing.
- Gate per slice: `npm run verify:fast` green; integration tests with `npm run test:integration` when Postgres is reachable.

---

## Slice A: port and logging adapter

### Task 1: Notifier port

**Files:**
- Create: `src/notifications/notifier.ts`

**Interfaces:**
- Produces: `NotificationKind`, `OutboundMessage`, abstract class `Notifier` with `send(message: OutboundMessage): Promise<void>`.

- [ ] **Step 1: Create the port (types only, no test needed)**

```ts
import type { NormalizedEmail } from '../common/email';

export type NotificationKind =
  | 'settlement_paid_bidder'
  | 'settlement_paid_athlete'
  | 'settlement_failed_bidder'
  | 'settlement_failed_athlete';

export type OutboundMessage = {
  kind: NotificationKind;
  to: NormalizedEmail;
  subject: string;
  text: string;
  idempotencyKey: string;
};

export abstract class Notifier {
  abstract send(message: OutboundMessage): Promise<void>;
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: PASS

### Task 2: Logging adapter and module

**Files:**
- Create: `src/notifications/logging-notifier.adapter.ts`
- Create: `src/notifications/logging-notifier.adapter.spec.ts`
- Create: `src/notifications/notifications.module.ts`

**Interfaces:**
- Consumes: `Notifier`, `OutboundMessage` from Task 1.
- Produces: `maskEmail(email: string): string`, `LoggingNotifierAdapter`, `NotificationsModule` (exports `Notifier`).

- [ ] **Step 1: Write the failing test**

```ts
import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { normalizeEmail } from '../common/email';
import { LoggingNotifierAdapter, maskEmail } from './logging-notifier.adapter';
import type { OutboundMessage } from './notifier';

const message: OutboundMessage = {
  kind: 'settlement_paid_bidder',
  to: normalizeEmail('Jane.Doe@example.com'),
  subject: 'Payment received',
  text: 'Body text',
  idempotencyKey: 'auction-1:settlement_paid_bidder',
};

describe('maskEmail', () => {
  it('keeps the first character and the domain', () => {
    expect(maskEmail('jane.doe@example.com')).toBe('j***@example.com');
  });
});

describe('LoggingNotifierAdapter', () => {
  let log: MockInstance;
  let debug: MockInstance;
  let adapter: LoggingNotifierAdapter;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    adapter = new LoggingNotifierAdapter();
  });

  afterEach(() => {
    log.mockRestore();
    debug.mockRestore();
  });

  describe('when a message is sent', () => {
    it('logs kind, masked recipient and key at log level', async () => {
      await adapter.send(message);

      expect(log).toHaveBeenCalledWith(
        'Notification settlement_paid_bidder to j***@example.com key auction-1:settlement_paid_bidder',
      );
    });

    it('logs subject and body at debug level only', async () => {
      await adapter.send(message);

      expect(debug).toHaveBeenCalledWith(expect.stringContaining('Body text'));
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Body text'));
    });

    it('never logs the full address', async () => {
      await adapter.send(message);

      const logged = [...log.mock.calls, ...debug.mock.calls].flat().join(' ');

      expect(logged).not.toContain('jane.doe@example.com');
    });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/notifications/logging-notifier.adapter.spec.ts`
Expected: FAIL, module `./logging-notifier.adapter` not found

- [ ] **Step 3: Implement**

```ts
import { Injectable, Logger } from '@nestjs/common';
import { Notifier, type OutboundMessage } from './notifier';

export function maskEmail(email: string): string {
  const atIndex = email.lastIndexOf('@');

  return `${email.slice(0, 1)}***${email.slice(atIndex)}`;
}

@Injectable()
export class LoggingNotifierAdapter extends Notifier {
  private readonly logger = new Logger(LoggingNotifierAdapter.name);

  send(message: OutboundMessage): Promise<void> {
    this.logger.log(`Notification ${message.kind} to ${maskEmail(message.to)} key ${message.idempotencyKey}`);
    this.logger.debug(`Notification ${message.idempotencyKey} subject: ${message.subject}\n${message.text}`);

    return Promise.resolve();
  }
}
```

`notifications.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { LoggingNotifierAdapter } from './logging-notifier.adapter';
import { Notifier } from './notifier';

@Module({
  providers: [{ provide: Notifier, useClass: LoggingNotifierAdapter }],
  exports: [Notifier],
})
export class NotificationsModule {}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/notifications && npm run lint && npm run lint:arch`
Expected: PASS

- [ ] **Step 5: Stage**

```bash
git add src/notifications
```
Commit message ready after review: `feat(notifications): add notifier port and logging adapter`

---

## Slice B: templates (pure)

### Task 3: Notification context type and message templates

**Files:**
- Create: `src/auctions/usecases/settle-auctions/notification-context.ts`
- Create: `src/auctions/usecases/settle-auctions/settlement-messages.ts`
- Create: `src/auctions/usecases/settle-auctions/settlement-messages.spec.ts`

**Interfaces:**
- Consumes: `OutboundMessage` (Task 1).
- Produces: `NotificationContext`; `SettlementOutcome = 'paid' | 'payment_failed'`; `settlementMessages(outcome: SettlementOutcome, context: NotificationContext): OutboundMessage[]` returning `[bidderMessage, athleteMessage]` in that order.

- [ ] **Step 1: Create the type file**

```ts
import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId } from '../../../common/ids';
import type { Cents } from '../../../common/money';

export type NotificationContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  raceTimezone: string;
  raceDate: Date;
  proofDeadlineAt: Date | null;
  amountCents: Cents;
  athlete: { name: string; email: NormalizedEmail };
  bidderEmail: NormalizedEmail;
};
```

- [ ] **Step 2: Write the failing test**

```ts
import { normalizeEmail } from '../../../common/email';
import { auctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { settlementMessages } from './settlement-messages';
import type { NotificationContext } from './notification-context';

const context: NotificationContext = {
  auctionId: auctionId('auction-1'),
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  raceTimezone: 'Europe/London',
  raceDate: new Date('2026-11-14T10:00:00Z'),
  proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
  amountCents: cents(5_000),
  athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  bidderEmail: normalizeEmail('sponsor@example.com'),
};

describe('settlementMessages', () => {
  describe('when the outcome is paid', () => {
    const [bidder, athlete] = settlementMessages('paid', context);

    it('addresses the bidder first and the athlete second', () => {
      expect(bidder.to).toBe('sponsor@example.com');
      expect(athlete.to).toBe('alex@example.com');
    });

    it('uses the paid kinds', () => {
      expect(bidder.kind).toBe('settlement_paid_bidder');
      expect(athlete.kind).toBe('settlement_paid_athlete');
    });

    it('tells the bidder the amount, zone, race and deadline', () => {
      expect(bidder.text).toContain('$50.00');
      expect(bidder.text).toContain('left pec');
      expect(bidder.text).toContain('Hyrox London');
      expect(bidder.text).toContain('Alex Runner');
      expect(bidder.text).toContain('November 16, 2026');
    });

    it('tells the athlete the next step without amount or bidder email', () => {
      expect(athlete.text).toContain('November 16, 2026');
      expect(athlete.text).not.toContain('$');
      expect(athlete.text).not.toContain('sponsor@example.com');
    });

    it('keys each message by auction and kind', () => {
      expect(bidder.idempotencyKey).toBe('auction-1:settlement_paid_bidder');
      expect(athlete.idempotencyKey).toBe('auction-1:settlement_paid_athlete');
    });
  });

  describe('when the outcome is paid and no proof deadline is stored', () => {
    it('falls back to generic wording', () => {
      const [bidder] = settlementMessages('paid', { ...context, proofDeadlineAt: null });

      expect(bidder.text).toContain('the proof deadline');
    });
  });

  describe('when the outcome is payment failed', () => {
    const [bidder, athlete] = settlementMessages('payment_failed', context);

    it('uses the failed kinds', () => {
      expect(bidder.kind).toBe('settlement_failed_bidder');
      expect(athlete.kind).toBe('settlement_failed_athlete');
    });

    it('tells the bidder that nothing was taken and no action is needed', () => {
      expect(bidder.text).toContain('No payment was taken');
      expect(bidder.text).toContain('No action is needed');
    });

    it('tells the athlete the spot is not sponsored without bidder details', () => {
      expect(athlete.text).toContain('not sponsored');
      expect(athlete.text).not.toContain('$');
      expect(athlete.text).not.toContain('sponsor@example.com');
    });
  });

  describe('when the zone has no label', () => {
    it('humanizes the enum name', () => {
      const [bidder] = settlementMessages('paid', { ...context, zone: 'SOME_NEW_ZONE' });

      expect(bidder.text).toContain('some new zone');
    });
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settlement-messages.spec.ts`
Expected: FAIL, module not found

- [ ] **Step 4: Implement `settlement-messages.ts`**

```ts
import type { NormalizedEmail } from '../../../common/email';
import type { Cents } from '../../../common/money';
import type { NotificationKind, OutboundMessage } from '../../../notifications/notifier';
import type { NotificationContext } from './notification-context';

export type SettlementOutcome = 'paid' | 'payment_failed';

const ZONE_LABELS: Record<string, string> = {
  LEFT_PEC: 'left pec',
  RIGHT_PEC: 'right pec',
  UPPER_BACK: 'upper back',
  LOWER_BACK: 'lower back',
  LEFT_ARM: 'left arm',
  RIGHT_ARM: 'right arm',
  LEFT_THIGH: 'left thigh',
  RIGHT_THIGH: 'right thigh',
  ASS: 'glutes',
};

const CENTS_PER_DOLLAR = 100;

function zoneLabel(zone: string): string {
  return ZONE_LABELS[zone] ?? zone.toLowerCase().replaceAll('_', ' ');
}

function formatAmount(amountCents: Cents): string {
  return `$${(amountCents / CENTS_PER_DOLLAR).toFixed(2)}`;
}

function formatDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone }).format(date);
}

function formatDeadline(context: NotificationContext): string {
  if (context.proofDeadlineAt === null) {
    return 'the proof deadline';
  }

  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: context.raceTimezone,
  }).format(context.proofDeadlineAt);
}

function build(
  context: NotificationContext,
  kind: NotificationKind,
  to: NormalizedEmail,
  subject: string,
  paragraphs: string[],
): OutboundMessage {
  return {
    kind,
    to,
    subject,
    text: [...paragraphs, `Reference: ${context.auctionId}`].join('\n\n'),
    idempotencyKey: `${context.auctionId}:${kind}`,
  };
}

function paidMessages(context: NotificationContext): OutboundMessage[] {
  const zone = zoneLabel(context.zone);
  const raceDay = formatDay(context.raceDate, context.raceTimezone);
  const deadline = formatDeadline(context);
  const { name } = context.athlete;

  return [
    build(
      context,
      'settlement_paid_bidder',
      context.bidderEmail,
      `Payment received: ${zone} sponsorship at ${context.raceName}`,
      [
        `We received your payment of ${formatAmount(context.amountCents)} for the ${zone} sponsorship spot with ${name} at ${context.raceName} on ${raceDay}.`,
        `${name} will carry your logo at the race and must submit proof by ${deadline}.`,
      ],
    ),
    build(
      context,
      'settlement_paid_athlete',
      context.athlete.email,
      `You have a sponsor: ${zone} at ${context.raceName}`,
      [
        `A sponsor has paid for your ${zone} spot at ${context.raceName} on ${raceDay}.`,
        `Next step: carry the sponsor's logo in the race and submit your proof by ${deadline}.`,
      ],
    ),
  ];
}

function failedMessages(context: NotificationContext): OutboundMessage[] {
  const zone = zoneLabel(context.zone);

  return [
    build(
      context,
      'settlement_failed_bidder',
      context.bidderEmail,
      `Payment failed: ${zone} sponsorship at ${context.raceName}`,
      [
        `You won the ${zone} sponsorship spot with ${context.athlete.name} at ${context.raceName}, but we could not collect the payment of ${formatAmount(context.amountCents)}. No payment was taken, and the spot has not been awarded to you.`,
        'No action is needed.',
      ],
    ),
    build(
      context,
      'settlement_failed_athlete',
      context.athlete.email,
      `Sponsorship spot not sold: ${zone} at ${context.raceName}`,
      [
        `The winning bid for your ${zone} spot at ${context.raceName} could not be paid, so this spot is not sponsored for this race. You do not need to do anything.`,
      ],
    ),
  ];
}

export function settlementMessages(outcome: SettlementOutcome, context: NotificationContext): OutboundMessage[] {
  return outcome === 'paid' ? paidMessages(context) : failedMessages(context);
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settlement-messages.spec.ts && npm run lint`
Expected: PASS

- [ ] **Step 6: Stage**

```bash
git add src/auctions/usecases/settle-auctions/notification-context.ts src/auctions/usecases/settle-auctions/settlement-messages.ts src/auctions/usecases/settle-auctions/settlement-messages.spec.ts
```
Commit message ready after review: `feat(auctions): add settlement notification templates`

---

## Slice C: wiring

### Task 4: Db context query

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts` (add select const near `settlementSelect`, add method at end of class, add imports `normalizeEmail`, `NotificationContext`)
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts` (append a `describe('loadNotificationContext')`; follow that file's existing Prisma mock setup)
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.int.spec.ts` (append one integration test using `createAuction`/`createBidder` fixtures)

**Interfaces:**
- Consumes: `NotificationContext` (Task 3), `normalizeEmail`.
- Produces: `SettleAuctionsUsecaseDb.loadNotificationContext(auctionId: AuctionId): Promise<NotificationContext | null>`.

- [ ] **Step 1: Write the failing unit tests** (reuse the file's existing `prisma` deep mock; fixture values below)

```ts
describe('loadNotificationContext', () => {
  const auctionRow = {
    zone: 'LEFT_PEC',
    proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
    raceEntry: {
      raceDate: new Date('2026-11-14T10:00:00Z'),
      race: { name: 'Hyrox London', timezone: 'Europe/London' },
      athlete: { name: 'Alex Runner', email: 'alex@example.com' },
    },
    bids: [{ amountCents: 5_000, bidder: { email: 'sponsor@example.com' } }],
  };

  describe('when the auction has a winning bid', () => {
    it('maps recipients, amount and race details', async () => {
      prisma.auction.findUnique.mockResolvedValue(auctionRow as never);

      await expect(db.loadNotificationContext(auctionId)).resolves.toEqual({
        auctionId,
        zone: 'LEFT_PEC',
        raceName: 'Hyrox London',
        raceTimezone: 'Europe/London',
        raceDate: auctionRow.raceEntry.raceDate,
        proofDeadlineAt: auctionRow.proofDeadlineAt,
        amountCents: 5_000,
        athlete: { name: 'Alex Runner', email: 'alex@example.com' },
        bidderEmail: 'sponsor@example.com',
      });
    });
  });

  describe('when the auction has no winning bid', () => {
    it('returns null', async () => {
      prisma.auction.findUnique.mockResolvedValue({ ...auctionRow, bids: [] } as never);

      await expect(db.loadNotificationContext(auctionId)).resolves.toBeNull();
    });
  });

  describe('when the auction does not exist', () => {
    it('returns null', async () => {
      prisma.auction.findUnique.mockResolvedValue(null);

      await expect(db.loadNotificationContext(auctionId)).resolves.toBeNull();
    });
  });
});
```

(`db`, `prisma`, `auctionId` are the names the existing spec already defines; read its header and align names before writing.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts`
Expected: FAIL, `loadNotificationContext` is not a function

- [ ] **Step 3: Implement**

Select constant:

```ts
const notificationSelect = {
  zone: true,
  proofDeadlineAt: true,
  raceEntry: {
    select: {
      raceDate: true,
      race: { select: { name: true, timezone: true } },
      athlete: { select: { name: true, email: true } },
    },
  },
  bids: {
    where: { status: 'WON' },
    take: 1,
    select: { amountCents: true, bidder: { select: { email: true } } },
  },
} satisfies Prisma.AuctionSelect;
```

Method:

```ts
async loadNotificationContext(auctionId: AuctionId): Promise<NotificationContext | null> {
  const auction = await this.prisma.auction.findUnique({ where: { id: auctionId }, select: notificationSelect });
  const won = auction?.bids[0];

  if (!auction || won === undefined) {
    return null;
  }

  return {
    auctionId,
    zone: auction.zone,
    raceName: auction.raceEntry.race.name,
    raceTimezone: auction.raceEntry.race.timezone,
    raceDate: auction.raceEntry.raceDate,
    proofDeadlineAt: auction.proofDeadlineAt,
    amountCents: cents(won.amountCents),
    athlete: { name: auction.raceEntry.athlete.name, email: normalizeEmail(auction.raceEntry.athlete.email) },
    bidderEmail: normalizeEmail(won.bidder.email),
  };
}
```

- [ ] **Step 4: Add the integration test**

In `settle-auctions.usecase.db.int.spec.ts`, using that file's existing `createAuction` / `createBidder` setup: create an auction with a `WON` bid, call `loadNotificationContext`, expect the bidder email, athlete email, the race name and `amountCents`. Add a second case: auction with only a `LOST` bid returns `null`.

- [ ] **Step 5: Run to verify**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts && npm run test:integration -- settle-auctions.usecase.db.int`
Expected: PASS (integration skipped locally when Postgres is unreachable; must pass in CI)

- [ ] **Step 6: Stage**

```bash
git add src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.int.spec.ts
```

### Task 5: SettlementNotifier

**Files:**
- Create: `src/auctions/usecases/settle-auctions/settlement-notifier.ts`
- Create: `src/auctions/usecases/settle-auctions/settlement-notifier.spec.ts`

**Interfaces:**
- Consumes: `SettleAuctionsUsecaseDb.loadNotificationContext` (Task 4), `settlementMessages`, `SettlementOutcome` (Task 3), `Notifier` (Task 1).
- Produces: `SettlementNotifier.notify(auctionId: AuctionId, outcome: SettlementOutcome): Promise<void>`, never rejects.

- [ ] **Step 1: Write the failing test**

```ts
import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { auctionId as toAuctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { Notifier } from '../../../notifications/notifier';
import type { NotificationContext } from './notification-context';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

const auctionId = toAuctionId('auction-1');
const context: NotificationContext = {
  auctionId,
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  raceTimezone: 'Europe/London',
  raceDate: new Date('2026-11-14T10:00:00Z'),
  proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
  amountCents: cents(5_000),
  athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  bidderEmail: normalizeEmail('sponsor@example.com'),
};

describe('SettlementNotifier', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let notifier: DeepMockProxy<Notifier>;
  let warn: MockInstance;
  let settlementNotifier: SettlementNotifier;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<SettleAuctionsUsecaseDb>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    db.loadNotificationContext.mockResolvedValue(context);
    settlementNotifier = new SettlementNotifier(db, notifier);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the outcome is paid', () => {
    it('sends the bidder and athlete paid messages', async () => {
      await settlementNotifier.notify(auctionId, 'paid');

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'settlement_paid_bidder',
        'settlement_paid_athlete',
      ]);
    });
  });

  describe('when the outcome is payment failed', () => {
    it('sends the bidder and athlete failed messages', async () => {
      await settlementNotifier.notify(auctionId, 'payment_failed');

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'settlement_failed_bidder',
        'settlement_failed_athlete',
      ]);
    });
  });

  describe('when sending the first message fails', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValueOnce(new Error('provider said sponsor@example.com is bad'));
    });

    it('still sends the second message', async () => {
      await settlementNotifier.notify(auctionId, 'paid');

      expect(notifier.send).toHaveBeenCalledTimes(2);
    });

    it('resolves and logs the error class without its message', async () => {
      await expect(settlementNotifier.notify(auctionId, 'paid')).resolves.toBeUndefined();

      const logged = warn.mock.calls.flat().join(' ');

      expect(logged).toContain('Error');
      expect(logged).not.toContain('sponsor@example.com');
    });
  });

  describe('when the context cannot be loaded', () => {
    beforeEach(() => {
      db.loadNotificationContext.mockRejectedValue(new Error('db down'));
    });

    it('resolves and sends nothing', async () => {
      await expect(settlementNotifier.notify(auctionId, 'paid')).resolves.toBeUndefined();

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when there is no winning bid', () => {
    beforeEach(() => {
      db.loadNotificationContext.mockResolvedValue(null);
    });

    it('sends nothing and warns', async () => {
      await settlementNotifier.notify(auctionId, 'payment_failed');

      expect(notifier.send).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settlement-notifier.spec.ts`
Expected: FAIL, module not found

- [ ] **Step 3: Implement**

```ts
import { Injectable, Logger } from '@nestjs/common';
import type { AuctionId } from '../../../common/ids';
import { Notifier, type OutboundMessage } from '../../../notifications/notifier';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { settlementMessages, type SettlementOutcome } from './settlement-messages';

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class SettlementNotifier {
  private readonly logger = new Logger(SettlementNotifier.name);

  constructor(
    private readonly db: SettleAuctionsUsecaseDb,
    private readonly notifier: Notifier,
  ) {}

  async notify(auctionId: AuctionId, outcome: SettlementOutcome): Promise<void> {
    try {
      const context = await this.db.loadNotificationContext(auctionId);

      if (context === null) {
        this.logger.warn(`Auction ${auctionId} has no winning bid to notify about`);

        return;
      }

      for (const message of settlementMessages(outcome, context)) {
        await this.deliver(auctionId, message);
      }
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} ${outcome} notifications skipped: ${errorClass(error)}`);
    }
  }

  private async deliver(auctionId: AuctionId, message: OutboundMessage): Promise<void> {
    try {
      await this.notifier.send(message);
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} notification ${message.kind} failed: ${errorClass(error)}`);
    }
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settlement-notifier.spec.ts && npm run lint && npm run lint:arch`
Expected: PASS

- [ ] **Step 5: Stage**

```bash
git add src/auctions/usecases/settle-auctions/settlement-notifier.ts src/auctions/usecases/settle-auctions/settlement-notifier.spec.ts
```

### Task 6: Usecase and module wiring plus integration test

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` (constructor + `settle()` + `fail()`)
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts` (provider + new describes)
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.module.ts`
- Modify: `src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts` (4th constructor arg + two cases)
- Modify: any other spec that constructs `SettleAuctionsUsecase` directly (find with `grep -rn "new SettleAuctionsUsecase\|SettleAuctionsUsecase," src`).

**Interfaces:**
- Consumes: `SettlementNotifier.notify` (Task 5), `NotificationsModule` (Task 2).
- Produces: nothing new for later tasks.

- [ ] **Step 1: Write the failing usecase tests**

In `settle-auctions.usecase.spec.ts`: add `let notifier: DeepMockProxy<SettlementNotifier>;`, `notifier = mockDeep<SettlementNotifier>(); notifier.notify.mockResolvedValue(undefined);` in `beforeEach`, and `{ provide: SettlementNotifier, useValue: notifier }` in providers. Then append (the file's existing `settlement()` helper, `stripe`, `db`, `auctionId` are reused):

```ts
describe('notifications', () => {
  describe('when the payment is captured and the outcome commits', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('notifies paid once', async () => {
      await usecase.execute(now);

      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(notifier.notify).toHaveBeenCalledWith(auctionId, 'paid');
    });

    it('notifies after the outcome is committed', async () => {
      await usecase.execute(now);

      expect(db.markPaid.mock.invocationCallOrder[0]).toBeLessThan(notifier.notify.mock.invocationCallOrder[0]);
    });
  });

  describe('when the payment is captured but another writer already settled', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
      db.markPaid.mockResolvedValue(false);
    });

    it('does not notify', async () => {
      await usecase.execute(now);

      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('when the payment fails and the outcome commits', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
    });

    it('notifies payment failed once', async () => {
      await usecase.execute(now);

      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(notifier.notify).toHaveBeenCalledWith(auctionId, 'payment_failed');
    });
  });

  describe('when the payment fails but another writer already settled', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
      db.markPaymentFailed.mockResolvedValue(false);
    });

    it('does not notify', async () => {
      await usecase.execute(now);

      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('when settlement defers on a transient error', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockRejectedValue(new StripeUnavailableError('down'));
    });

    it('does not notify', async () => {
      await usecase.execute(now);

      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });
});
```

(Check `StripeUnavailableError`'s constructor signature in `src/common/stripe-errors.ts` and match the existing deferral test in this spec.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`
Expected: FAIL (notify never called)

- [ ] **Step 3: Implement the usecase change**

Constructor gains a fourth dependency:

```ts
constructor(
  private readonly db: SettleAuctionsUsecaseDb,
  private readonly stripe: StripeGateway,
  private readonly escrow: EscrowTransactionService,
  private readonly notifier: SettlementNotifier,
) {}
```

In `settle()`, replace the final `return 'paid';` with:

```ts
await this.notifier.notify(settlement.auctionId, 'paid');

return 'paid';
```

Replace `fail()`'s tail:

```ts
const result = this.reportFailMove(settlement, moved);

if (moved) {
  await this.notifier.notify(settlement.auctionId, 'payment_failed');
}

return result;
```

Import `SettlementNotifier` from `./settlement-notifier`.

`settle-auctions.module.ts`:

```ts
imports: [StripeModule, EscrowModule, NotificationsModule],
providers: [SettleAuctionsUsecase, SettleAuctionsUsecaseDb, SettlementNotifier],
```

- [ ] **Step 4: Fix every direct constructor call**

Run: `grep -rn "new SettleAuctionsUsecase(" src`
In `close-then-settle.int.spec.ts` build the fourth argument with a recording stub:

```ts
notifier = mockDeep<Notifier>();
notifier.send.mockResolvedValue(undefined);
settle = new SettleAuctionsUsecase(
  new SettleAuctionsUsecaseDb(prisma),
  stripe,
  new EscrowTransactionService(new EscrowTransactionDb(prisma), stripe),
  new SettlementNotifier(new SettleAuctionsUsecaseDb(prisma), notifier),
);
```

- [ ] **Step 5: Add integration cases** to `close-then-settle.int.spec.ts`

Inside `when the hold captures`:

```ts
it('sends the paid receipt to the bidder and the start-proof notice to the athlete', async () => {
  await runTick(close, settle);

  expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
    'settlement_paid_athlete',
    'settlement_paid_bidder',
  ]);
});

it('sends nothing on a second tick', async () => {
  await runTick(close, settle);
  notifier.send.mockClear();
  await runTick(close, settle);

  expect(notifier.send).not.toHaveBeenCalled();
});
```

Add a describe for the failure path using the file's existing declined-charge setup (hold unavailable plus declined `chargeSavedCard`): expect `settlement_failed_bidder` and `settlement_failed_athlete`. Add:

```ts
describe('when the notifier throws', () => {
  beforeEach(() => {
    stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    notifier.send.mockRejectedValue(new Error('provider down'));
  });

  it('still ends awaiting proof', async () => {
    await runTick(close, settle);

    const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

    expect(auction.outcome).toBe('AWAITING_PROOF');
  });
});
```

- [ ] **Step 6: Run everything**

Run: `npm run verify:fast && npm run test:integration`
Expected: PASS

- [ ] **Step 7: Stage and stop for review**

```bash
git add src/auctions/usecases/settle-auctions
```
Tell the user it is staged and ready for `/crit`. Commit message ready after review: `feat(auctions): notify winner and athlete when settlement finishes`

---

## Self-review

- Spec coverage: port (T1), logging adapter with masking and debug-only bodies (T2), four templates (T3), post-commit hook gated on `moved` and failure isolation (T5, T6), context query without migration (T4), PII rules (T2, T3, T5 tests), idempotency (T6 tests for lost CAS and second tick). Open questions Q1-Q9 stay open in the spec; none block the plan, but Q5 (athlete amount), Q8 (zone label) and Q9 (USD) change template text only.
- Type consistency: `NotificationContext` lives in `notification-context.ts` (T3) and is imported by T4, T5; `SettlementOutcome` from `settlement-messages.ts` (T3); `notify(auctionId, outcome)` signature is the same in T5 and T6; `OutboundMessage` from T1 is used by T2, T3, T5.
- Placeholder scan: Task 4 step 1/4 and Task 6 step 4/5 tell the builder to align names with existing spec fixtures rather than printing those headers; the assertions and code are given.
