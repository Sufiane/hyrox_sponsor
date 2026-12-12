# HYR-25 Job Monitoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An in-process monitor that probes the database for stuck payment and auction jobs every 5 minutes and logs one stable-coded line per breached signal plus a heartbeat per run.

**Architecture:** New `src/job-health/` module: pure signal evaluation, a read-only db class with one probe per signal, a flat service that logs findings, and an `@Interval` task. No usecase layer, no migration, no new dependency.

**Tech Stack:** NestJS 12, `@nestjs/schedule`, Prisma 6, Vitest, `vitest-mock-extended`.

**Spec:** `docs/specs/2026-12-12-hyr-25-job-monitoring-design.md`

## Ticket split (top of plan)

| PR | Tasks | Est. lines | Depends on |
|---|---|---|---|
| docs | spec, this plan, Task 6 (runbook, README) | ~320 docs | none |
| A: probes | Tasks 1, 2 | ~430 | none |
| B: runtime | Tasks 3, 4, 5 | ~290 | A |

Each PR is backend only, one actor (system, read-only). A changes no runtime behavior; B turns the monitor on. Task 6 (docs) can ride the docs PR or follow B. Total code ~720 lines incl. tests, under the ~800 cap per PR. Open decisions in spec section 8 must be answered before Task 3 (thresholds, per-instance duplicates) and Task 6 (platform-specific search strings).

## Global Constraints

- Hexagonal split: `*.db.ts` is the only file importing Prisma; service and signals have no ORM import. No barrel files.
- Explicit return types on every function and method. No single-letter variables. No inline `if`; blank line before `if`/`for`/`return`/`throw` unless first in block. No `!!`.
- Constructor injections are `private readonly`. Numeric literals of 5+ digits use `_` (`300_000`).
- Pin versions exactly if a dependency is touched (none expected).
- Error and log codes are snake_case. No PII, no amounts, no card data in monitor logs.
- Tests: nested `describe('when ...')` per condition, short `it` titles.
- Conventional commits, each ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop before commit if the user has not said to commit (global rule: review via `/crit` first).
- Gates before done: `npm run lint`, `npm run lint:arch`, `npm run typecheck`, `npm test`, `npm run test:integration`.

## File structure

| File | Responsibility |
|---|---|
| `src/job-health/job-health.signals.ts` | `SignalCode`, `Probe`, `Finding`, severity table, thresholds, `evaluateSignals` (pure) |
| `src/job-health/job-health.signals.spec.ts` | pure tests |
| `src/job-health/job-health.db.ts` | `JobHealthDb.probeAll(now)` read-only Prisma probes |
| `src/job-health/job-health.db.spec.ts` | mocked Prisma `where` shape tests |
| `src/job-health/job-health.db.int.spec.ts` | boundary tests on throwaway Postgres |
| `src/job-health/job-health.service.ts` | `check(now)` logs findings and heartbeat |
| `src/job-health/job-health.service.spec.ts` | log format tests |
| `src/job-health/job-health.task.ts` | `@Interval`, guard, env gate |
| `src/job-health/job-health.task.spec.ts` | task tests |
| `src/job-health/job-health.module.ts` | providers |
| `src/app.module.ts` | import `JobHealthModule` |
| `src/config/env.validation.ts` (+ spec) | `JOB_MONITOR_ENABLED` |
| `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` (+ spec) | log-code prefix |
| `docs/runbooks/payment-job-alerts.md`, `README.md` | catalog and notes |

---

## PR A: probes

### Task 1: signal evaluation (pure)

**Files:**
- Create: `src/job-health/job-health.signals.ts`
- Test: `src/job-health/job-health.signals.spec.ts`

**Interfaces:**
- Produces:
  - `SIGNAL_CODES` (readonly tuple of the 9 codes), `type SignalCode`
  - `type Severity = 'error' | 'warn'`
  - `type ProbeSample = { auctionId: AuctionId; since: Date }`
  - `type Probe = { count: number; sample: readonly ProbeSample[] }`
  - `type Finding = { code: SignalCode; severity: Severity; count: number; oldestAgeMinutes: number; auctionIds: readonly AuctionId[] }`
  - `THRESHOLDS` (millis and counts), `SAMPLE_SIZE = 5`
  - `evaluateSignals(probes: Record<SignalCode, Probe>, now: Date): Finding[]`

- [ ] **Step 1: Write the failing test**

```ts
import { auctionId } from '../common/ids';
import { SIGNAL_CODES, evaluateSignals, type Probe, type SignalCode } from './job-health.signals';

const now = new Date('2026-12-12T12:00:00Z');
const empty: Probe = { count: 0, sample: [] };

function probes(overrides: Partial<Record<SignalCode, Probe>>): Record<SignalCode, Probe> {
  const base = Object.fromEntries(SIGNAL_CODES.map((code) => [code, empty])) as Record<SignalCode, Probe>;

  return { ...base, ...overrides };
}

describe('evaluateSignals', () => {
  describe('when no probe has rows', () => {
    it('returns no findings', () => {
      expect(evaluateSignals(probes({}), now)).toEqual([]);
    });
  });

  describe('when settlement_stuck has rows', () => {
    const since = new Date('2026-12-12T10:25:00Z');
    const result = evaluateSignals(
      probes({ settlement_stuck: { count: 7, sample: [{ auctionId: auctionId('a1'), since }] } }),
      now,
    );

    it('reports an error finding with the full count', () => {
      expect(result).toEqual([
        { code: 'settlement_stuck', severity: 'error', count: 7, oldestAgeMinutes: 95, auctionIds: [auctionId('a1')] },
      ]);
    });
  });

  describe('when payment_failed_recent has rows', () => {
    it('reports a warn finding', () => {
      const since = new Date('2026-12-12T11:00:00Z');
      const [finding] = evaluateSignals(
        probes({ payment_failed_recent: { count: 1, sample: [{ auctionId: auctionId('a2'), since }] } }),
        now,
      );

      expect(finding?.severity).toBe('warn');
    });
  });

  describe('when several signals have rows', () => {
    it('keeps the declared signal order', () => {
      const sample = [{ auctionId: auctionId('a3'), since: now }];
      const codes = evaluateSignals(
        probes({
          expiry_overdue: { count: 1, sample },
          auction_close_overdue: { count: 1, sample },
        }),
        now,
      ).map((finding) => finding.code);

      expect(codes).toEqual(['auction_close_overdue', 'expiry_overdue']);
    });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/job-health/job-health.signals.spec.ts`
Expected: FAIL, module `./job-health.signals` not found.

- [ ] **Step 3: Write the implementation**

```ts
import type { AuctionId } from '../common/ids';

export const SIGNAL_CODES = [
  'auction_close_overdue',
  'settlement_stuck',
  'settlement_attempts_high',
  'payment_failed_recent',
  'payout_stuck',
  'payout_attempts_high',
  'expiry_attempts_high',
  'expiry_overdue',
  'refund_blocked_pending_proof',
] as const;

export type SignalCode = (typeof SIGNAL_CODES)[number];
export type Severity = 'error' | 'warn';
export type ProbeSample = { auctionId: AuctionId; since: Date };
export type Probe = { count: number; sample: readonly ProbeSample[] };
export type Finding = {
  code: SignalCode;
  severity: Severity;
  count: number;
  oldestAgeMinutes: number;
  auctionIds: readonly AuctionId[];
};

const MINUTE_MILLIS = 60_000;
const HOUR_MILLIS = 3_600_000;

export const SAMPLE_SIZE = 5;

export const THRESHOLDS = {
  closeOverdueMillis: 15 * MINUTE_MILLIS,
  settlementStuckMillis: HOUR_MILLIS,
  paymentFailedWindowMillis: 24 * HOUR_MILLIS,
  payoutStuckMillis: 24 * HOUR_MILLIS,
  expiryOverdueMillis: HOUR_MILLIS,
  attempts: 3,
} as const;

const SEVERITY: Record<SignalCode, Severity> = {
  auction_close_overdue: 'error',
  settlement_stuck: 'error',
  settlement_attempts_high: 'error',
  payment_failed_recent: 'warn',
  payout_stuck: 'error',
  payout_attempts_high: 'error',
  expiry_attempts_high: 'error',
  expiry_overdue: 'error',
  refund_blocked_pending_proof: 'warn',
};

export function evaluateSignals(probes: Record<SignalCode, Probe>, now: Date): Finding[] {
  const findings: Finding[] = [];

  for (const code of SIGNAL_CODES) {
    const probe = probes[code];

    if (probe.count === 0) {
      continue;
    }

    const oldest = probe.sample[0];
    const ageMillis = oldest === undefined ? 0 : now.getTime() - oldest.since.getTime();

    findings.push({
      code,
      severity: SEVERITY[code],
      count: probe.count,
      oldestAgeMinutes: Math.max(0, Math.floor(ageMillis / MINUTE_MILLIS)),
      auctionIds: probe.sample.map((sample) => sample.auctionId),
    });
  }

  return findings;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/job-health/job-health.signals.spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/job-health/job-health.signals.ts src/job-health/job-health.signals.spec.ts
git commit -m "feat(job-health): add signal evaluation for stuck payment and auction jobs"
```

### Task 2: probe db

**Files:**
- Create: `src/job-health/job-health.db.ts`
- Test: `src/job-health/job-health.db.spec.ts`, `src/job-health/job-health.db.int.spec.ts`

**Interfaces:**
- Consumes: `Probe`, `SignalCode`, `SIGNAL_CODES`, `THRESHOLDS`, `SAMPLE_SIZE` from Task 1; `PrismaService`; `auctionId` from `src/common/ids`.
- Produces: `JobHealthDb.probeAll(now: Date): Promise<Record<SignalCode, Probe>>`.

The `where` per signal (all on `auction`, `t(x)` = `new Date(now - x)`):

| Code | `where` | reference field (ordered asc) |
|---|---|---|
| `auction_close_overdue` | `{ status: 'OPEN', closeAt: { lt: t(closeOverdueMillis) } }` | `closeAt` |
| `settlement_stuck` | `{ outcome: 'PAYMENT_PENDING', closeAt: { lt: t(settlementStuckMillis) } }` | `closeAt` |
| `settlement_attempts_high` | `{ outcome: 'PAYMENT_PENDING', settlementAttempts: { gte: 3 } }` | `updatedAt` |
| `payment_failed_recent` | `{ outcome: 'PAYMENT_FAILED', updatedAt: { gte: t(paymentFailedWindowMillis) } }` | `updatedAt` |
| `payout_stuck` | `{ outcome: 'PROOF_APPROVED', updatedAt: { lt: t(payoutStuckMillis) } }` | `updatedAt` |
| `payout_attempts_high` | `{ outcome: 'PROOF_APPROVED', payoutAttempts: { gte: 3 } }` | `updatedAt` |
| `expiry_attempts_high` | `{ outcome: 'AWAITING_PROOF', expiryAttempts: { gte: 3 } }` | `updatedAt` |
| `expiry_overdue` | `{ outcome: 'AWAITING_PROOF', proofDeadlineAt: { lt: t(expiryOverdueMillis) }, OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }] }` | `proofDeadlineAt` |
| `refund_blocked_pending_proof` | `{ outcome: 'AWAITING_PROOF', proofDeadlineAt: { lt: now }, sponsorshipProof: { reviewStatus: 'PENDING' } }` | `proofDeadlineAt` |

- [ ] **Step 1: Write the failing mocked test**

```ts
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { PrismaService } from '../prisma/prisma.service';
import { auctionId } from '../common/ids';
import { JobHealthDb } from './job-health.db';
import { SIGNAL_CODES } from './job-health.signals';

const now = new Date('2026-12-12T12:00:00Z');
const hourAgo = new Date('2026-12-12T11:00:00Z');

describe('JobHealthDb.probeAll', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: JobHealthDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.auction.count.mockResolvedValue(0);
    prisma.auction.findMany.mockResolvedValue([]);
    db = new JobHealthDb(prisma);
  });

  describe('when probing', () => {
    it('returns one probe per signal code', async () => {
      const result = await db.probeAll(now);

      expect(Object.keys(result).sort()).toEqual([...SIGNAL_CODES].sort());
    });

    it('queries stuck settlements by outcome and close time', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PAYMENT_PENDING', closeAt: { lt: hourAgo } },
      });
    });

    it('queries high settlement attempts at the threshold', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PAYMENT_PENDING', settlementAttempts: { gte: 3 } },
      });
    });

    it('queries refund-blocked auctions by pending proof', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { lt: now }, sponsorshipProof: { reviewStatus: 'PENDING' } },
      });
    });
  });

  describe('when rows match', () => {
    beforeEach(() => {
      prisma.auction.count.mockResolvedValue(9);
      prisma.auction.findMany.mockResolvedValue([
        { id: 'a1', closeAt: hourAgo, updatedAt: now, proofDeadlineAt: null },
      ] as never);
    });

    it('returns the full count and a sample capped at five, oldest first', async () => {
      const result = await db.probeAll(now);

      expect(result.settlement_stuck).toEqual({
        count: 9,
        sample: [{ auctionId: auctionId('a1'), since: hourAgo }],
      });
      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 5, orderBy: { closeAt: 'asc' } }),
      );
    });
  });
});
```

Add one `it` each for the other six signals asserting the exact `where` from the table above (copy the table's object literal into `toHaveBeenCalledWith({ where: ... })`).

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/job-health/job-health.db.spec.ts`
Expected: FAIL, `JobHealthDb` not found.

- [ ] **Step 3: Write the implementation**

```ts
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { auctionId, type AuctionId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';
import { SAMPLE_SIZE, THRESHOLDS, type Probe, type SignalCode } from './job-health.signals';

type Reference = 'closeAt' | 'updatedAt' | 'proofDeadlineAt';
type Definition = { where: Prisma.AuctionWhereInput; reference: Reference };

const PROOF_MISSING: Prisma.AuctionWhereInput['OR'] = [
  { sponsorshipProof: { is: null } },
  { sponsorshipProof: { reviewStatus: 'REJECTED' } },
];

function before(now: Date, millis: number): Date {
  return new Date(now.getTime() - millis);
}

function definitions(now: Date): Record<SignalCode, Definition> {
  return {
    auction_close_overdue: {
      where: { status: 'OPEN', closeAt: { lt: before(now, THRESHOLDS.closeOverdueMillis) } },
      reference: 'closeAt',
    },
    settlement_stuck: {
      where: { outcome: 'PAYMENT_PENDING', closeAt: { lt: before(now, THRESHOLDS.settlementStuckMillis) } },
      reference: 'closeAt',
    },
    settlement_attempts_high: {
      where: { outcome: 'PAYMENT_PENDING', settlementAttempts: { gte: THRESHOLDS.attempts } },
      reference: 'updatedAt',
    },
    payment_failed_recent: {
      where: { outcome: 'PAYMENT_FAILED', updatedAt: { gte: before(now, THRESHOLDS.paymentFailedWindowMillis) } },
      reference: 'updatedAt',
    },
    payout_stuck: {
      where: { outcome: 'PROOF_APPROVED', updatedAt: { lt: before(now, THRESHOLDS.payoutStuckMillis) } },
      reference: 'updatedAt',
    },
    payout_attempts_high: {
      where: { outcome: 'PROOF_APPROVED', payoutAttempts: { gte: THRESHOLDS.attempts } },
      reference: 'updatedAt',
    },
    expiry_attempts_high: {
      where: { outcome: 'AWAITING_PROOF', expiryAttempts: { gte: THRESHOLDS.attempts } },
      reference: 'updatedAt',
    },
    expiry_overdue: {
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { lt: before(now, THRESHOLDS.expiryOverdueMillis) },
        OR: PROOF_MISSING,
      },
      reference: 'proofDeadlineAt',
    },
    refund_blocked_pending_proof: {
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { lt: now },
        sponsorshipProof: { reviewStatus: 'PENDING' },
      },
      reference: 'proofDeadlineAt',
    },
  };
}

@Injectable()
export class JobHealthDb {
  constructor(private readonly prisma: PrismaService) {}

  async probeAll(now: Date): Promise<Record<SignalCode, Probe>> {
    const entries = Object.entries(definitions(now)) as [SignalCode, Definition][];
    const probes = await Promise.all(entries.map(([, definition]) => this.probe(definition)));

    return Object.fromEntries(entries.map(([code], index) => [code, probes[index]])) as Record<SignalCode, Probe>;
  }

  private async probe(definition: Definition): Promise<Probe> {
    const [count, rows] = await Promise.all([
      this.prisma.auction.count({ where: definition.where }),
      this.prisma.auction.findMany({
        where: definition.where,
        orderBy: { [definition.reference]: 'asc' },
        take: SAMPLE_SIZE,
        select: { id: true, closeAt: true, updatedAt: true, proofDeadlineAt: true },
      }),
    ]);

    return {
      count,
      sample: rows.map((row) => ({
        auctionId: auctionId(row.id) as AuctionId,
        since: row[definition.reference] ?? row.updatedAt,
      })),
    };
  }
}
```

Note: if `auctionId` from `src/common/ids` already returns `AuctionId`, drop the `as AuctionId` cast and the unused type import. Check its signature first.

- [ ] **Step 4: Run mocked test, then write integration spec**

Run: `npx vitest run src/job-health/job-health.db.spec.ts`
Expected: PASS.

Integration spec `src/job-health/job-health.db.int.spec.ts`: copy the Postgres setup, seeding helpers and cleanup from `src/auctions/usecases/expire-proofs/expire-proofs.usecase.db.int.spec.ts`. For each signal seed one auction just inside the threshold (should count) and one just outside (should not), with `now` fixed, then assert `probeAll(now)` counts, for example:

```ts
describe('when a PAYMENT_PENDING auction closed 61 minutes ago', () => {
  it('counts it as settlement_stuck', async () => {
    const result = await db.probeAll(now);

    expect(result.settlement_stuck.count).toBe(1);
  });
});

describe('when a PAYMENT_PENDING auction closed 59 minutes ago', () => {
  it('does not count it', async () => { /* same shape, expect 0 */ });
});
```

Cover all 9 signals including the `expiry_overdue` proof variants (no proof, REJECTED proof counted; PENDING and APPROVED not counted) and `refund_blocked_pending_proof` (PENDING only).

Run: `npm run test:integration -- src/job-health`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/job-health/job-health.db.ts src/job-health/job-health.db.spec.ts src/job-health/job-health.db.int.spec.ts
git commit -m "feat(job-health): add read-only probes for stuck payment and auction jobs"
```

---

## PR B: runtime (after A merged)

### Task 3: env flag

**Files:**
- Modify: `src/config/env.validation.ts` (after `AUCTION_SCHEDULER_ENABLED`, line ~156)
- Test: `src/config/env.validation.spec.ts` (new `describe('validateEnv JOB_MONITOR_ENABLED')` mirroring the block at line 348)

- [ ] **Step 1: Write the failing test**

```ts
describe('validateEnv JOB_MONITOR_ENABLED', () => {
  describe('when unset', () => {
    it('defaults to true', () => {
      expect(validateEnv(validEnv).JOB_MONITOR_ENABLED).toBe(true);
    });
  });

  describe('when "false"', () => {
    it('parses to false', () => {
      expect(validateEnv({ ...validEnv, JOB_MONITOR_ENABLED: 'false' }).JOB_MONITOR_ENABLED).toBe(false);
    });
  });

  describe('when not a boolean string', () => {
    it('is rejected', () => {
      expect(() => validateEnv({ ...validEnv, JOB_MONITOR_ENABLED: 'yes' })).toThrow('env_invalid');
    });
  });
});
```

- [ ] **Step 2: Run:** `npx vitest run src/config/env.validation.spec.ts` Expected: FAIL (undefined / not rejected).

- [ ] **Step 3: Implement** (same transform as the scheduler flag)

```ts
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') {
      return true;
    }

    if (value === 'false') {
      return false;
    }

    return value;
  })
  @IsBoolean()
  JOB_MONITOR_ENABLED: boolean = true;
```

- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat(config): add job monitor enabled flag"` (with the two files added).

### Task 4: service

**Files:**
- Create: `src/job-health/job-health.service.ts`
- Test: `src/job-health/job-health.service.spec.ts`

**Interfaces:**
- Consumes: `JobHealthDb.probeAll`, `evaluateSignals`, `SIGNAL_CODES`.
- Produces: `JobHealthService.check(now: Date): Promise<number>` returning the number of findings.

- [ ] **Step 1: Write the failing test**

```ts
import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId } from '../common/ids';
import type { JobHealthDb } from './job-health.db';
import { JobHealthService } from './job-health.service';
import { SIGNAL_CODES, type Probe, type SignalCode } from './job-health.signals';

const now = new Date('2026-12-12T12:00:00Z');
const empty: Probe = { count: 0, sample: [] };

function probes(overrides: Partial<Record<SignalCode, Probe>>): Record<SignalCode, Probe> {
  const base = Object.fromEntries(SIGNAL_CODES.map((code) => [code, empty])) as Record<SignalCode, Probe>;

  return { ...base, ...overrides };
}

describe('JobHealthService.check', () => {
  let db: DeepMockProxy<JobHealthDb>;
  let service: JobHealthService;
  let log: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<JobHealthDb>();
    service = new JobHealthService(db);
  });

  afterEach(() => vi.restoreAllMocks());

  describe('when nothing is breached', () => {
    beforeEach(() => db.probeAll.mockResolvedValue(probes({})));

    it('logs only the heartbeat', async () => {
      const count = await service.check(now);

      expect(count).toBe(0);
      expect(log).toHaveBeenCalledWith('job_health alerts=0 signals=9');
      expect(error).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('when an error signal is breached', () => {
    beforeEach(() =>
      db.probeAll.mockResolvedValue(
        probes({
          settlement_stuck: {
            count: 3,
            sample: [
              { auctionId: auctionId('a1'), since: new Date('2026-12-12T10:25:00Z') },
              { auctionId: auctionId('a2'), since: new Date('2026-12-12T10:30:00Z') },
            ],
          },
        }),
      ),
    );

    it('logs a coded error line', async () => {
      await service.check(now);

      expect(error).toHaveBeenCalledWith('job_alert code=settlement_stuck count=3 oldest_age_min=95 auctions=a1,a2');
    });

    it('still logs the heartbeat with the alert count', async () => {
      await service.check(now);

      expect(log).toHaveBeenCalledWith('job_health alerts=1 signals=9');
    });
  });

  describe('when a warn signal is breached', () => {
    beforeEach(() =>
      db.probeAll.mockResolvedValue(
        probes({
          payment_failed_recent: { count: 1, sample: [{ auctionId: auctionId('a3'), since: now }] },
        }),
      ),
    );

    it('logs a coded warn line', async () => {
      await service.check(now);

      expect(warn).toHaveBeenCalledWith('job_alert code=payment_failed_recent count=1 oldest_age_min=0 auctions=a3');
    });
  });

  describe('when the probes throw', () => {
    beforeEach(() => db.probeAll.mockRejectedValue(new Error('db down')));

    it('rejects without logging a heartbeat', async () => {
      await expect(service.check(now)).rejects.toThrow('db down');
      expect(log).not.toHaveBeenCalled();
    });
  });
});
```

- [ ] **Step 2: Run:** `npx vitest run src/job-health/job-health.service.spec.ts` Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
import { Injectable, Logger } from '@nestjs/common';
import { JobHealthDb } from './job-health.db';
import { SIGNAL_CODES, evaluateSignals, type Finding } from './job-health.signals';

function describeFinding(finding: Finding): string {
  return `job_alert code=${finding.code} count=${finding.count} oldest_age_min=${finding.oldestAgeMinutes} auctions=${finding.auctionIds.join(',')}`;
}

@Injectable()
export class JobHealthService {
  private readonly logger = new Logger(JobHealthService.name);

  constructor(private readonly db: JobHealthDb) {}

  async check(now: Date): Promise<number> {
    const probes = await this.db.probeAll(now);
    const findings = evaluateSignals(probes, now);

    for (const finding of findings) {
      if (finding.severity === 'error') {
        this.logger.error(describeFinding(finding));
      } else {
        this.logger.warn(describeFinding(finding));
      }
    }

    this.logger.log(`job_health alerts=${findings.length} signals=${SIGNAL_CODES.length}`);

    return findings.length;
  }
}
```

- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat(job-health): log coded alerts and a heartbeat per check"`

### Task 5: task, module, wiring

**Files:**
- Create: `src/job-health/job-health.task.ts`, `src/job-health/job-health.task.spec.ts`, `src/job-health/job-health.module.ts`
- Modify: `src/app.module.ts` (add `JobHealthModule` to `imports`)

**Interfaces:**
- Consumes: `JobHealthService.check`, `ConfigService` key `JOB_MONITOR_ENABLED`.
- Produces: `JobHealthTask.tick(): Promise<void>`.

- [ ] **Step 1: Write the failing test**

```ts
import { Logger } from '@nestjs/common';
import { type Mock } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { JobHealthService } from './job-health.service';
import { JobHealthTask } from './job-health.task';

describe('JobHealthTask', () => {
  let service: DeepMockProxy<JobHealthService>;
  let config: { get: Mock };
  let task: JobHealthTask;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service = mockDeep<JobHealthService>();
    config = { get: vi.fn().mockReturnValue(true) };
    task = new JobHealthTask(service, config as never);
  });

  afterEach(() => vi.restoreAllMocks());

  describe('when the monitor is disabled', () => {
    beforeEach(() => config.get.mockReturnValue(false));

    it('does not check', async () => {
      await task.tick();

      expect(service.check).not.toHaveBeenCalled();
    });
  });

  describe('when enabled', () => {
    it('checks once with the current time', async () => {
      await task.tick();

      expect(service.check).toHaveBeenCalledTimes(1);
      expect(service.check).toHaveBeenCalledWith(expect.any(Date));
    });
  });

  describe('when a check is still running', () => {
    it('skips the overlapping tick', async () => {
      let release: () => void = () => undefined;

      service.check.mockReturnValue(new Promise<number>((resolve) => (release = () => resolve(0))));

      const first = task.tick();

      await task.tick();
      release();
      await first;

      expect(service.check).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the check throws', () => {
    beforeEach(() => service.check.mockRejectedValue(new Error('db down')));

    it('logs job_health_probe_failed and keeps running', async () => {
      await task.tick();

      expect(error).toHaveBeenCalledWith('job_health_probe_failed: db down');

      await task.tick();

      expect(service.check).toHaveBeenCalledTimes(2);
    });
  });
});
```

- [ ] **Step 2: Run:** `npx vitest run src/job-health/job-health.task.spec.ts` Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`job-health.task.ts`:

```ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import type { EnvironmentVariables } from '../config/env.validation';
import { JobHealthService } from './job-health.service';

const CHECK_INTERVAL_MILLIS = 300_000;

@Injectable()
export class JobHealthTask {
  private readonly logger = new Logger(JobHealthTask.name);
  private running = false;

  constructor(
    private readonly health: JobHealthService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  @Interval(CHECK_INTERVAL_MILLIS)
  async tick(): Promise<void> {
    if (!this.config.get('JOB_MONITOR_ENABLED', { infer: true }) || this.running) {
      return;
    }

    this.running = true;

    try {
      await this.health.check(new Date());
    } catch (error) {
      this.logger.error(`job_health_probe_failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
```

`job-health.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { JobHealthDb } from './job-health.db';
import { JobHealthService } from './job-health.service';
import { JobHealthTask } from './job-health.task';

@Module({
  providers: [JobHealthService, JobHealthDb, JobHealthTask],
})
export class JobHealthModule {}
```

`PrismaModule` is global in this app (verify in `src/prisma/prisma.module.ts`; if not, import it here). Add `JobHealthModule` to `AppModule.imports` and its import line.

- [ ] **Step 4: Run:** `npx vitest run src/job-health src/config` and `npm run lint:arch`. Expected: PASS; dependency-cruiser rules accept the new module (it must not import `auctions`).
- [ ] **Step 5: Commit:** `git commit -m "feat(job-health): run the monitor every five minutes"`

### Task 5b: stable code on the lost-CAS-after-capture line

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts:146`
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts` (find the existing assertion on `money already collected`)

- [ ] **Step 1:** In the spec, change the expected message to start with `settlement_cas_lost_after_capture: Auction ... money already collected on ... but the auction was settled by another writer`. Run it; Expected: FAIL.
- [ ] **Step 2:** Prefix the logged string at line 146 with `settlement_cas_lost_after_capture: `. Keep the rest of the text unchanged.
- [ ] **Step 3:** Run the settle spec. Expected: PASS.
- [ ] **Step 4:** Commit: `git commit -m "feat(auctions): add stable code to lost settlement update after capture"`

---

## Task 6: runbook and README (docs PR or follow B)

**Files:**
- Create: `docs/runbooks/payment-job-alerts.md`
- Modify: `README.md` (Auction scheduling section near line 172-178)

- [ ] **Step 1:** Write the runbook with these sections, each concrete:
  1. How it works: monitor every 5 min, `job_alert` and `job_health` line formats, `JOB_MONITOR_ENABLED`, N-instance duplicates.
  2. Signal catalog table: code, severity, condition, what it means, first response (query to find rows, what to check in Stripe, which job retries, when to escalate). First responses:
     - `settlement_stuck` / `settlement_attempts_high`: read `Auction <id> settlement deferred` lines for the cause; check `settlement_earlier_charge_unadoptable` and `payment_reconciliation_duplicate_charge`; look at the PaymentIntent list for the bidder's customer in Stripe; a retry runs automatically every 5 min after the lease; never edit outcome by hand without checking Stripe first.
     - `payment_failed_recent`: staff review, bidder not yet notified of terminal failure.
     - `payout_stuck` / `payout_attempts_high`: grep `payout deferred` and `payout blocked` (Connect account not ready).
     - `expiry_attempts_high` / `expiry_overdue`: grep `expiry deferred`, `refund not ready`.
     - `refund_blocked_pending_proof`: staff proof review queue is backlogged (HYR-28 review).
     - `auction_close_overdue`: scheduler off or crashed; check `AUCTION_SCHEDULER_ENABLED` on every instance.
  3. Existing log catalog (not coded by this ticket): every error line listed in spec section 1, with meaning and action, plus the tick counter line and `settlement_cas_lost_after_capture`.
  4. External alert rules to create once the log platform is chosen: any `job_alert` at error, `job_health_probe_failed`, no `job_health` line for 15 minutes, any log line containing `settlement_cas_lost_after_capture`, `payment_reconciliation_duplicate_charge`, `settlement_earlier_charge_unadoptable`. State plainly that platform-specific syntax is not verified.
- [ ] **Step 2:** README: add a "Monitoring (HYR-25)" paragraph after the scheduler notes linking the runbook; document `JOB_MONITOR_ENABLED` next to `AUCTION_SCHEDULER_ENABLED`.
- [ ] **Step 3:** Commit: `git commit -m "docs(monitoring): add payment job alert runbook"`

## Self-review

- Spec coverage: signals 4.2 (Tasks 1, 2), log contract 4.3 (Task 4), heartbeat and failed-probe line (Tasks 4, 5), multi-instance and env flag 4.5 (Tasks 3, 5), log-code touch-up 4.4 (Task 5b), runbook and scope (Task 6), testing section including the integration spec (Task 2). Reconciliation, HYR-70 and dispute signals are explicitly deferred (spec 4.2, 10).
- Type consistency: `Probe`, `Finding`, `SignalCode`, `SIGNAL_CODES`, `THRESHOLDS`, `SAMPLE_SIZE` defined in Task 1 and used unchanged in Tasks 2 and 4; `check` returns `Promise<number>` in Task 4 and is awaited unused in Task 5.
- Known soft spots for the builder to confirm: the exact signature of `auctionId` in `src/common/ids`; whether `PrismaModule` is global; the existing `money already collected` assertion text in the settle spec; the integration seed helpers (copy from the expire-proofs int spec).
- Visual check (`show-me`) on this plan was not run by the planner; coordinator can run it before dispatch.
