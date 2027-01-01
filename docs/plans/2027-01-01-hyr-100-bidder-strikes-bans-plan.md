# HYR-100 Bidder Strikes and Bans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record strikes against bidders who fail to pay, abandon SCA, or lose a dispute; ban temporarily then permanently at configurable thresholds; block banned bidders at bid time with `bidder_banned`; give staff an audited API to inspect, ban, unban and remove strikes.

**Architecture:** A `bidder_strikes` ledger plus three ban columns on `bidders`. One race-safe recorder function (`recordBidderStrike(tx, input, policy)`) called inside the existing settlement and dispute-uphold transactions so the strike commits with the outcome flip. Pure ban rules in `bidder-strike.policy.ts`. Enforcement is a single pre-check in `PlaceBidUsecase.cardedBidder`, before the Stripe hold. Staff reversal, ban and unban are usecases with their own db classes. Mirrors the athlete design in `src/trust`.

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), `vitest-mock-extended`. One migration. No new dependencies (so no version pins to add).

**Spec:** `docs/specs/2027-01-01-hyr-100-bidder-strikes-bans-design.md`. Assumes every decision in spec section 10. If one changes (notably Q1 thresholds, Q2 `dispute_lost`, Q3 SCA), stop and re-plan the affected slice.

## Proposed ticket split (stacked PRs, one commit each)

Total about 1,950 lines with tests and docs, over the ~800 cap. Everything is backend, so no web slice and no shared-package slice. One layer per slice; each slice is independently mergeable and leaves `main` green.

| Slice | Content | Actor | Est. lines | Depends on |
|---|---|---|---|---|
| S0 | docs: spec and this plan | none | ~620 (docs only) | none |
| S1 | schema + contract: migration, `schema.prisma`, `BidderStrikeId`, reason union, env config, pure ban policy | none | ~340 | S0 |
| S2 | ledger recorder + bid-time enforcement (`bidder_banned`) | bidder | ~430 | S1 |
| S3a | triggers: unpaid settlement and abandoned SCA (thread `strikeReason` through fallback into the two db writes) | system job | ~300 | S2 |
| S3b | trigger: dispute resolved `UPHOLD` | staff | ~200 | S2 |
| S4a | staff API: list strikes and ban status, remove strike | staff | ~400 | S2 |
| S4b | staff API: manual ban, unban, runbook section | staff | ~380 | S4a |

S3a, S3b and S4a are independent of each other and can be built in parallel after S2. S4b reuses the S4a controller, service and module, so it follows S4a. Follow-ups (spec section 9) are separate Linear tickets, not part of any slice.

Per-task estimates below add up to these slice totals.

## Global Constraints

- Repo style: explicit return types; no single-letter variables (`i`, `j`, `k` only in indexed `for`); braces and own-line bodies for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: `*.service.ts` and `*.usecase.ts` never import Prisma (`npm run lint:arch` enforces). Brand casts only in `*.db.ts`. Errors are snake_case codes; log the readable detail with the class `Logger` at the throw site (`warn` for not found).
- Tests: nested `describe('when ...')`, `it` titles state only the outcome, shared setup in the describe's `beforeEach`.
- Conventional commits, one commit per slice, for example `feat(bidders): add bidder strike ledger and bid-time ban check`. Stage and stop; do not commit before the user runs `/crit`. Commit messages end with the attribution line given in the session.
- Branch naming: `hyr-100` for S1, stacked `hyr-100-b` and so on; rename before opening a PR, never after.
- Commands from the worktree root. Unit: `npx vitest run <path>`. Integration: `npm run test:integration`. Final gate per slice: `npm run verify`.
- Dependencies: none added. If one becomes necessary, pin the exact version (no caret or tilde).
- Defaults (spec section 3): `BIDDER_STRIKE_TEMP_BAN_THRESHOLD=3`, `BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD=5`, `BIDDER_TEMP_BAN_DAYS=14`, `BIDDER_STRIKE_EXPIRY_DAYS=180`.
- Error codes (spec section 5): `bidder_banned` 403, `bidder_not_found` 404, `bidder_strike_not_found` 404, `bidder_strike_already_reversed` 409, `bidder_not_banned` 409, `bidder_strike_id_invalid`.

## File map

| File | Responsibility | Slice |
|---|---|---|
| `prisma/schema.prisma`, `prisma/migrations/20270101100000_add_bidder_strikes/migration.sql` | ledger table, ban columns | S1 |
| `src/common/ids.ts` | `BidderStrikeId`, `bidderStrikeId()` | S1 |
| `src/common/bidder-strike-reason.ts` | closed reason union and guard | S1 |
| `src/config/env.validation.ts` | four env vars with defaults | S1 |
| `src/bidders/bidder-strike.config.ts`, `bidder-strike-config.module.ts` | injectable policy values, boot-time consistency check | S1 |
| `src/bidders/bidder-strike.policy.ts` | pure `isBidderBanned`, `decideBan`, `strikeCutoff` | S1 |
| `src/bidders/bidder-strike-recorder.db.ts` | `recordBidderStrike(tx, input, policy)` | S2 |
| `src/bids/usecases/place-bid/place-bid.usecase.ts`, `.usecase.db.ts` | ban check, select ban columns | S2 |
| `src/auctions/usecases/settle-auctions/*`, `resolve-payment-actions.usecase.ts` | thread `strikeReason`, record in tx | S3a |
| `src/disputes/usecases/resolve-dispute/*` | record `dispute_lost` in `uphold` | S3b |
| `src/bidders/bidder-strike.db.ts`, `bidder-strike.service.ts`, `staff-bidder-strike.controller.ts`, `bidder-strikes.module.ts`, `dto/*` | staff reads, delegates | S4a/S4b |
| `src/bidders/usecases/reverse-bidder-strike/`, `ban-bidder/`, `unban-bidder/` | staff mutations | S4a/S4b |
| `docs/runbooks/strikes-and-bans.md` | bidder section | S4b |

---

# Slice S1: schema and contract (~340 lines)

### Task 1: Migration and Prisma schema (~70 lines)

**Files:**
- Modify: `prisma/schema.prisma` (model `Bidder` at ~line 162, model `Auction` relations, add `BidderStrike`)
- Create: `prisma/migrations/20270101100000_add_bidder_strikes/migration.sql`

**Interfaces:**
- Produces: Prisma `BidderStrike` model (`id, bidderId, reason, triggeringAuctionId, reversedAt, reversedBy, createdAt`), `Bidder.bannedAt`, `Bidder.banExpiresAt`, `Bidder.banReason`.

- [ ] **Step 1: Edit `schema.prisma`**

In `model Bidder` add after `tokenVersion`:

```prisma
  bannedAt     DateTime? @map("banned_at") @db.Timestamptz(3)
  banExpiresAt DateTime? @map("ban_expires_at") @db.Timestamptz(3)
  banReason    String?   @map("ban_reason")
```

and in its relations block `strikes BidderStrike[]`. Add `bidderStrikes BidderStrike[]` to `model Auction` next to `strikes Strike[]`. Add after `model Strike`:

```prisma
model BidderStrike {
  id                  String    @id @default(cuid())
  bidderId            String    @map("bidder_id")
  reason              String
  triggeringAuctionId String?   @map("triggering_auction_id")
  reversedAt          DateTime? @map("reversed_at") @db.Timestamptz(3)
  reversedBy          String?   @map("reversed_by")
  createdAt           DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)

  bidder            Bidder   @relation(fields: [bidderId], references: [id])
  triggeringAuction Auction? @relation(fields: [triggeringAuctionId], references: [id], onDelete: SetNull)

  @@unique([bidderId, triggeringAuctionId])
  @@index([bidderId, createdAt])
  @@map("bidder_strikes")
}
```

- [ ] **Step 2: Write the migration SQL by hand**

```sql
ALTER TABLE "bidders"
  ADD COLUMN "banned_at" TIMESTAMPTZ(3),
  ADD COLUMN "ban_expires_at" TIMESTAMPTZ(3),
  ADD COLUMN "ban_reason" TEXT;

CREATE TABLE "bidder_strikes" (
  "id" TEXT NOT NULL,
  "bidder_id" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "triggering_auction_id" TEXT,
  "reversed_at" TIMESTAMPTZ(3),
  "reversed_by" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bidder_strikes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bidder_strikes_bidder_id_triggering_auction_id_key"
  ON "bidder_strikes"("bidder_id", "triggering_auction_id");
CREATE INDEX "bidder_strikes_bidder_id_created_at_idx" ON "bidder_strikes"("bidder_id", "created_at");

ALTER TABLE "bidder_strikes"
  ADD CONSTRAINT "bidder_strikes_bidder_id_fkey" FOREIGN KEY ("bidder_id") REFERENCES "bidders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bidder_strikes"
  ADD CONSTRAINT "bidder_strikes_triggering_auction_id_fkey" FOREIGN KEY ("triggering_auction_id")
  REFERENCES "auctions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

- [ ] **Step 3: Verify schema and client**

Run: `npx prisma validate && npx prisma generate && npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --exit-code`
Expected: validate OK; diff exits 0 (migration matches schema). If the diff reports drift, fix the SQL, not the schema.

### Task 2: Branded id and reason union (~70 lines)

**Files:**
- Modify: `src/common/ids.ts` (next to `StrikeId`, lines 14 and 57), `src/common/ids.spec.ts`
- Create: `src/common/bidder-strike-reason.ts`, `src/common/bidder-strike-reason.spec.ts`

**Interfaces:**
- Produces: `type BidderStrikeId`, `bidderStrikeId(value: string): BidderStrikeId` (throws `bidder_strike_id_invalid`); `BIDDER_STRIKE_REASON`, `type BidderStrikeReason = 'payment_failed' | 'sca_abandoned' | 'dispute_lost'`, `isBidderStrikeReason(value: string): value is BidderStrikeReason`.

- [ ] **Step 1: Failing tests**

Add to `ids.spec.ts`, following the existing `strikeId` block: valid cuid passes, empty string throws `bidder_strike_id_invalid`. Create `bidder-strike-reason.spec.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { BIDDER_STRIKE_REASON, isBidderStrikeReason } from './bidder-strike-reason';

describe('isBidderStrikeReason', () => {
  describe('when the value is a known reason', () => {
    it.each(Object.values(BIDDER_STRIKE_REASON))('accepts %s', (reason) => {
      expect(isBidderStrikeReason(reason)).toBe(true);
    });
  });

  describe('when the value is unknown', () => {
    it('rejects it', () => {
      expect(isBidderStrikeReason('proof_missed_deadline')).toBe(false);
    });
  });
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/common/ids.spec.ts src/common/bidder-strike-reason.spec.ts`
Expected: FAIL (missing exports).

- [ ] **Step 3: Implement**

`ids.ts`: `export type BidderStrikeId = Brand<string, 'BidderStrikeId'>;` and

```ts
export function bidderStrikeId(value: string): BidderStrikeId {
  return validatedId(value, 'bidder_strike_id_invalid') as BidderStrikeId;
}
```

`bidder-strike-reason.ts`:

```ts
export const BIDDER_STRIKE_REASON = {
  PAYMENT_FAILED: 'payment_failed',
  SCA_ABANDONED: 'sca_abandoned',
  DISPUTE_LOST: 'dispute_lost',
} as const;

export type BidderStrikeReason = (typeof BIDDER_STRIKE_REASON)[keyof typeof BIDDER_STRIKE_REASON];

const BIDDER_STRIKE_REASONS: readonly string[] = Object.values(BIDDER_STRIKE_REASON);

export function isBidderStrikeReason(value: string): value is BidderStrikeReason {
  return BIDDER_STRIKE_REASONS.includes(value);
}
```

- [ ] **Step 4: Run to confirm pass**

Run: `npx vitest run src/common/ids.spec.ts src/common/bidder-strike-reason.spec.ts`
Expected: PASS.

### Task 3: Env vars and injectable config (~110 lines)

**Files:**
- Modify: `src/config/env.validation.ts` (constants block ~line 18, class body after `BIDDER_TOKEN_TTL_SECONDS` ~line 131), `src/config/env.validation.spec.ts`
- Create: `src/bidders/bidder-strike.config.ts`, `src/bidders/bidder-strike.config.spec.ts`, `src/bidders/bidder-strike-config.module.ts`

**Interfaces:**
- Produces: `BidderStrikeConfig` with readonly `tempBanThreshold`, `permanentBanThreshold`, `tempBanDays`, `expiryDays` (numbers); `BidderStrikeConfigModule` exporting it.

- [ ] **Step 1: Failing tests**

In `env.validation.spec.ts` mirror the `BIDDER_TOKEN_TTL_SECONDS` blocks: unset gives 3, 5, 14, 180; `BIDDER_TEMP_BAN_DAYS=0` is rejected. In `bidder-strike.config.spec.ts`:

```ts
import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { BidderStrikeConfig } from './bidder-strike.config';

function configWith(values: Record<string, number>): ConfigService<never, true> {
  return { get: (key: string): number => values[key] } as unknown as ConfigService<never, true>;
}

const DEFAULTS = {
  BIDDER_STRIKE_TEMP_BAN_THRESHOLD: 3,
  BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: 5,
  BIDDER_TEMP_BAN_DAYS: 14,
  BIDDER_STRIKE_EXPIRY_DAYS: 180,
};

describe('BidderStrikeConfig', () => {
  describe('when the thresholds are consistent', () => {
    it('exposes the values', () => {
      const config = new BidderStrikeConfig(configWith(DEFAULTS));

      expect(config.tempBanThreshold).toBe(3);
      expect(config.permanentBanThreshold).toBe(5);
      expect(config.tempBanDays).toBe(14);
      expect(config.expiryDays).toBe(180);
    });
  });

  describe('when the permanent threshold is not above the temporary one', () => {
    it('fails at construction', () => {
      expect(
        () => new BidderStrikeConfig(configWith({ ...DEFAULTS, BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: 3 })),
      ).toThrow('bidder_strike_thresholds_invalid');
    });
  });
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/config/env.validation.spec.ts src/bidders/bidder-strike.config.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`env.validation.ts` constants: `DEFAULT_BIDDER_STRIKE_TEMP_BAN_THRESHOLD = 3`, `DEFAULT_BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD = 5`, `DEFAULT_BIDDER_TEMP_BAN_DAYS = 14`, `DEFAULT_BIDDER_STRIKE_EXPIRY_DAYS = 180`. Class fields, each following the existing pattern:

```ts
  @Type(() => Number)
  @IsInt()
  @Min(1)
  BIDDER_STRIKE_TEMP_BAN_THRESHOLD: number = DEFAULT_BIDDER_STRIKE_TEMP_BAN_THRESHOLD;
```

(repeat for the other three names, all `@Min(1)`).

`bidder-strike.config.ts`:

```ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';

@Injectable()
export class BidderStrikeConfig {
  readonly tempBanThreshold: number;
  readonly permanentBanThreshold: number;
  readonly tempBanDays: number;
  readonly expiryDays: number;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.tempBanThreshold = config.get('BIDDER_STRIKE_TEMP_BAN_THRESHOLD', { infer: true });
    this.permanentBanThreshold = config.get('BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD', { infer: true });
    this.tempBanDays = config.get('BIDDER_TEMP_BAN_DAYS', { infer: true });
    this.expiryDays = config.get('BIDDER_STRIKE_EXPIRY_DAYS', { infer: true });

    if (this.permanentBanThreshold <= this.tempBanThreshold) {
      throw new Error('bidder_strike_thresholds_invalid');
    }
  }
}
```

`bidder-strike-config.module.ts`: `@Module({ providers: [BidderStrikeConfig], exports: [BidderStrikeConfig] })`. Mirror how `bidder-token.module.ts` obtains `ConfigService` (import `ConfigModule` only if that module does).

- [ ] **Step 4: Run to confirm pass**

Run: `npx vitest run src/config/env.validation.spec.ts src/bidders/bidder-strike.config.spec.ts`
Expected: PASS.

### Task 4: Pure ban policy (~90 lines)

**Files:**
- Create: `src/bidders/bidder-strike.policy.ts`, `src/bidders/bidder-strike.policy.spec.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:

```ts
export type BanPolicy = { tempBanThreshold: number; permanentBanThreshold: number; tempBanDays: number; expiryDays: number };
export type BanState = { bannedAt: Date | null; banExpiresAt: Date | null };
export type BanDecision = { kind: 'none' } | { kind: 'temporary'; expiresAt: Date } | { kind: 'permanent' };
export const BAN_REASON_STRIKE_LIMIT = 'strike_limit';
export const BAN_REASON_MANUAL = 'manual';
export function isBidderBanned(state: BanState, now: Date): boolean;
export function isPermanentBan(state: BanState): boolean;
export function strikeCutoff(now: Date, policy: Pick<BanPolicy, 'expiryDays'>): Date;
export function decideBan(activeCount: number, state: BanState, now: Date, policy: BanPolicy): BanDecision;
```

`BanPolicy` is structurally satisfied by `BidderStrikeConfig`, so the config instance is passed directly.

- [ ] **Step 1: Failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { decideBan, isBidderBanned, strikeCutoff, type BanPolicy } from './bidder-strike.policy';

const POLICY: BanPolicy = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };
const NOW = new Date('2027-03-01T12:00:00.000Z');
const CLEAN = { bannedAt: null, banExpiresAt: null };
const DAY_MS = 86_400_000;

describe('isBidderBanned', () => {
  describe('when never banned', () => {
    it('is false', () => {
      expect(isBidderBanned(CLEAN, NOW)).toBe(false);
    });
  });

  describe('when a temporary ban has not expired', () => {
    it('is true', () => {
      expect(isBidderBanned({ bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() + DAY_MS) }, NOW)).toBe(true);
    });
  });

  describe('when a temporary ban has expired', () => {
    it('is false', () => {
      expect(isBidderBanned({ bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(false);
    });
  });

  describe('when the ban is permanent', () => {
    it('is true', () => {
      expect(isBidderBanned({ bannedAt: NOW, banExpiresAt: null }, NOW)).toBe(true);
    });
  });
});

describe('strikeCutoff', () => {
  it('is expiryDays before now', () => {
    expect(strikeCutoff(NOW, POLICY).getTime()).toBe(NOW.getTime() - 180 * DAY_MS);
  });
});

describe('decideBan', () => {
  describe('when below the temporary threshold', () => {
    it('does nothing', () => {
      expect(decideBan(2, CLEAN, NOW, POLICY)).toEqual({ kind: 'none' });
    });
  });

  describe('when at the temporary threshold and not banned', () => {
    it('bans temporarily for tempBanDays', () => {
      expect(decideBan(3, CLEAN, NOW, POLICY)).toEqual({
        kind: 'temporary',
        expiresAt: new Date(NOW.getTime() + 14 * DAY_MS),
      });
    });
  });

  describe('when at the temporary threshold and a temporary ban is active', () => {
    it('does nothing', () => {
      const active = { bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() + DAY_MS) };

      expect(decideBan(4, active, NOW, POLICY)).toEqual({ kind: 'none' });
    });
  });

  describe('when at the temporary threshold and the earlier ban has expired', () => {
    it('bans temporarily again', () => {
      const expired = { bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() - 1) };

      expect(decideBan(4, expired, NOW, POLICY).kind).toBe('temporary');
    });
  });

  describe('when at the permanent threshold', () => {
    it('bans permanently, even over an active temporary ban', () => {
      const active = { bannedAt: NOW, banExpiresAt: new Date(NOW.getTime() + DAY_MS) };

      expect(decideBan(5, active, NOW, POLICY)).toEqual({ kind: 'permanent' });
    });
  });

  describe('when already permanently banned', () => {
    it('does nothing', () => {
      expect(decideBan(9, { bannedAt: NOW, banExpiresAt: null }, NOW, POLICY)).toEqual({ kind: 'none' });
    });
  });
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/bidders/bidder-strike.policy.spec.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

```ts
const DAY_MS = 86_400_000;

export const BAN_REASON_STRIKE_LIMIT = 'strike_limit';
export const BAN_REASON_MANUAL = 'manual';

export type BanPolicy = {
  tempBanThreshold: number;
  permanentBanThreshold: number;
  tempBanDays: number;
  expiryDays: number;
};
export type BanState = { bannedAt: Date | null; banExpiresAt: Date | null };
export type BanDecision = { kind: 'none' } | { kind: 'temporary'; expiresAt: Date } | { kind: 'permanent' };

export function isPermanentBan(state: BanState): boolean {
  return state.bannedAt !== null && state.banExpiresAt === null;
}

export function isBidderBanned(state: BanState, now: Date): boolean {
  if (state.bannedAt === null) {
    return false;
  }

  return state.banExpiresAt === null || state.banExpiresAt > now;
}

export function strikeCutoff(now: Date, policy: Pick<BanPolicy, 'expiryDays'>): Date {
  return new Date(now.getTime() - policy.expiryDays * DAY_MS);
}

export function decideBan(activeCount: number, state: BanState, now: Date, policy: BanPolicy): BanDecision {
  if (activeCount >= policy.permanentBanThreshold && !isPermanentBan(state)) {
    return { kind: 'permanent' };
  }

  if (activeCount >= policy.tempBanThreshold && !isBidderBanned(state, now)) {
    return { kind: 'temporary', expiresAt: new Date(now.getTime() + policy.tempBanDays * DAY_MS) };
  }

  return { kind: 'none' };
}
```

- [ ] **Step 4: Run to confirm pass, then the slice gate**

Run: `npx vitest run src/bidders/bidder-strike.policy.spec.ts && npm run verify`
Expected: PASS. Stage S1 and stop for `/crit`.

---

# Slice S2: recorder and enforcement (~430 lines)

### Task 5: Recorder (~260 lines with tests)

**Files:**
- Create: `src/bidders/bidder-strike-recorder.db.ts`, `src/bidders/bidder-strike-recorder.db.spec.ts`, `src/bidders/bidder-strike-recorder.db.int.spec.ts`

**Interfaces:**
- Consumes: `BanPolicy`, `decideBan`, `strikeCutoff`, `BAN_REASON_STRIKE_LIMIT` (Task 4); `BidderStrikeReason` (Task 2).
- Produces:

```ts
export type RecordBidderStrikeInput = { bidderId: BidderId; auctionId: AuctionId; reason: BidderStrikeReason };
export type RecordBidderStrikeResult = { recorded: boolean; activeCount: number; ban: 'none' | 'temporary' | 'permanent' };
export function recordBidderStrike(tx: Prisma.TransactionClient, input: RecordBidderStrikeInput, policy: BanPolicy): Promise<RecordBidderStrikeResult>;
export function activeStrikeWhere(bidderId: BidderId, now: Date, policy: Pick<BanPolicy, 'expiryDays'>): Prisma.BidderStrikeWhereInput;
```

- [ ] **Step 1: Failing unit tests** (`vitest-mock-extended` `mockDeep<Prisma.TransactionClient>()`, copy the setup style from `src/trust/strike-recorder.db.spec.ts`)

Cases, each its own `describe('when ...')`:
1. bidder row missing (`$queryRaw` returns `[]`): rejects with `bidder_not_found`, no insert.
2. replay (`createMany` count 0): returns `{ recorded: false, ban: 'none' }`, `bidder.update` not called.
3. first strike (count 1, clean): `{ recorded: true, activeCount: 1, ban: 'none' }`, no update.
4. third strike, clean bidder: `bidder.update` called with `{ bannedAt: <Date>, banExpiresAt: <Date 14 days out>, banReason: 'strike_limit' }`, result `ban: 'temporary'`.
5. fifth strike: update with `banExpiresAt: null`, result `permanent`.
6. third strike while a temporary ban is active (mock lock row with future `ban_expires_at`): no update.
7. count query receives `reversedAt: null` and `createdAt: { gt: cutoff }` (assert via `toHaveBeenCalledWith(expect.objectContaining(...))`).

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/bidders/bidder-strike-recorder.db.spec.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

```ts
import type { Prisma } from '@prisma/client';
import type { AuctionId, BidderId } from '../common/ids';
import type { BidderStrikeReason } from '../common/bidder-strike-reason';
import { BAN_REASON_STRIKE_LIMIT, decideBan, strikeCutoff, type BanPolicy } from './bidder-strike.policy';

export type RecordBidderStrikeInput = { bidderId: BidderId; auctionId: AuctionId; reason: BidderStrikeReason };

export type RecordBidderStrikeResult = {
  recorded: boolean;
  activeCount: number;
  ban: 'none' | 'temporary' | 'permanent';
};

type LockedBidder = { banned_at: Date | null; ban_expires_at: Date | null };

export function activeStrikeWhere(
  bidderId: BidderId,
  now: Date,
  policy: Pick<BanPolicy, 'expiryDays'>,
): Prisma.BidderStrikeWhereInput {
  return { bidderId, reversedAt: null, createdAt: { gt: strikeCutoff(now, policy) } };
}

export async function recordBidderStrike(
  tx: Prisma.TransactionClient,
  input: RecordBidderStrikeInput,
  policy: BanPolicy,
): Promise<RecordBidderStrikeResult> {
  const locked = await tx.$queryRaw<LockedBidder[]>`
    SELECT "banned_at", "ban_expires_at" FROM "bidders" WHERE "id" = ${input.bidderId} FOR UPDATE
  `;

  if (locked.length === 0) {
    throw new Error('bidder_not_found');
  }

  const now = new Date();
  const inserted = await tx.bidderStrike.createMany({
    data: [{ bidderId: input.bidderId, reason: input.reason, triggeringAuctionId: input.auctionId }],
    skipDuplicates: true,
  });
  const activeCount = await tx.bidderStrike.count({ where: activeStrikeWhere(input.bidderId, now, policy) });

  if (inserted.count === 0) {
    return { recorded: false, activeCount, ban: 'none' };
  }

  const decision = decideBan(
    activeCount,
    { bannedAt: locked[0].banned_at, banExpiresAt: locked[0].ban_expires_at },
    now,
    policy,
  );

  if (decision.kind === 'none') {
    return { recorded: true, activeCount, ban: 'none' };
  }

  await tx.bidder.update({
    where: { id: input.bidderId },
    data: {
      bannedAt: now,
      banExpiresAt: decision.kind === 'temporary' ? decision.expiresAt : null,
      banReason: BAN_REASON_STRIKE_LIMIT,
    },
  });

  return { recorded: true, activeCount, ban: decision.kind };
}
```

- [ ] **Step 4: Run to confirm pass**

Run: `npx vitest run src/bidders/bidder-strike-recorder.db.spec.ts`
Expected: PASS.

- [ ] **Step 5: Integration spec**

Copy the harness of `src/trust/strike-recorder.db.int.spec.ts`. Cases: two parallel transactions each recording a strike (different auctions) for a bidder at 2 active strikes end with exactly one temporary ban set; a second strike for the same `(bidder, auction)` inserts nothing; a strike older than `expiryDays` (insert with a back-dated `createdAt`) is not counted. Run: `npm run test:integration -- src/bidders/bidder-strike-recorder.db.int.spec.ts`. Expected: PASS.

### Task 6: Bid-time enforcement (~170 lines with tests)

**Files:**
- Modify: `src/bids/usecases/place-bid/place-bid.usecase.db.ts:74-92` (`findBidder`, `BiddingBidder` type), `src/bids/usecases/place-bid/place-bid.usecase.ts:111-135` (`cardedBidder`)
- Test: `src/bids/usecases/place-bid/place-bid.usecase.spec.ts`, `place-bid.usecase.db.spec.ts`, `place-bid.usecase.int.spec.ts` (one banned case)

**Interfaces:**
- Consumes: `isBidderBanned` (Task 4).
- Produces: `BiddingBidder` gains `bannedAt: Date | null; banExpiresAt: Date | null`. Error `ForbiddenError('bidder_banned')`.

- [ ] **Step 1: Failing tests** in `place-bid.usecase.spec.ts`, following the existing fixture for a carded bidder:

```ts
describe('when the bidder has an active temporary ban', () => {
  beforeEach(() => {
    db.findBidder.mockResolvedValue({ ...CARDED, bannedAt: new Date(), banExpiresAt: new Date(Date.now() + 3_600_000) });
  });

  it('rejects with bidder_banned', async () => {
    await expect(usecase.execute(INPUT)).rejects.toMatchObject({ message: 'bidder_banned' });
  });

  it('does not request a Stripe hold', async () => {
    await usecase.execute(INPUT).catch(() => undefined);

    expect(stripe.authorizeHold).not.toHaveBeenCalled();
  });
});

describe('when the bidder is permanently banned', () => {
  it('rejects with bidder_banned', ...);   // banExpiresAt: null
});

describe('when the bidder ban has expired', () => {
  it('places the bid', ...);               // banExpiresAt in the past
});
```

Use the file's actual fixture names (`CARDED`, `INPUT` stand for whatever the spec already defines). Add a db spec assertion that `findBidder` selects and returns `bannedAt` and `banExpiresAt`.

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/bids/usecases/place-bid/`
Expected: FAIL on the new cases.

- [ ] **Step 3: Implement**

`findBidder`: add `bannedAt: true, banExpiresAt: true` to `select` and `bannedAt: bidder.bannedAt, banExpiresAt: bidder.banExpiresAt` to the return. In `cardedBidder`, right after `this.tokens.assertCurrent(...)`:

```ts
    if (isBidderBanned({ bannedAt: bidder.bannedAt, banExpiresAt: bidder.banExpiresAt }, new Date())) {
      const until = bidder.banExpiresAt === null ? 'permanent' : `until ${bidder.banExpiresAt.toISOString()}`;

      this.logger.warn(`Bid refused: bidder ${bidder.id} is banned (${until})`);

      throw new ForbiddenError('bidder_banned');
    }
```

Import `isBidderBanned` from `../../../bidders/bidder-strike.policy`.

- [ ] **Step 4: Run to confirm pass, then the slice gate**

Run: `npx vitest run src/bids/ && npm run test:integration -- src/bids/usecases/place-bid/place-bid.usecase.int.spec.ts && npm run verify`
Expected: PASS. Stage S2 and stop for `/crit`.

---

# Slice S3a: unpaid settlement and abandoned SCA triggers (~300 lines)

### Task 7: Thread `strikeReason` and record in the fail transactions (~300 lines with tests)

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/runner-up-fallback.ts:17-21,40-100` (`FallbackInput`, `fallBack`, `exhaust`), `settle-auctions.usecase.db.ts:54-62,353-440` (`FailedSettlement`, `HandOver`, `handOver`, `markPaymentFailed`, constructor), `settle-auctions.usecase.ts:412-425` (`fail`), `src/auctions/usecases/resolve-payment-actions/resolve-payment-actions.usecase.ts:147-155` (`expire`), the settle and resolve-payment-actions modules (import `BidderStrikeConfigModule`)
- Not changed: `resolve-stuck-settlement.usecase.ts` (staff force-fail passes no reason, so no strike; add a spec asserting the omission)
- Test: the matching `*.spec.ts`, `settle-auctions.usecase.db.spec.ts`, `settle-auctions.usecase.db.int.spec.ts`

**Interfaces:**
- Consumes: `recordBidderStrike`, `BidderStrikeConfig` (Tasks 3, 5), `BidderStrikeReason` (Task 2).
- Produces:

```ts
export type BidderStrikeCharge = { bidderId: BidderId; reason: BidderStrikeReason };
FallbackInput   += { strikeReason?: BidderStrikeReason }
FailedSettlement += { strike?: BidderStrikeCharge }
HandOver         += { strike?: BidderStrikeCharge }
```

Define `BidderStrikeCharge` in `settle-auctions.usecase.db.ts` next to `FailedSettlement`.

- [ ] **Step 1: Failing tests**

`runner-up-fallback.spec.ts`:
- `when strikeReason is given and the candidate is handed over`: `db.handOver` called with `strike: { bidderId: failedBid.bidderId, reason }`.
- `when strikeReason is given and the chain is exhausted`: `db.markPaymentFailed` called with the same `strike`.
- `when strikeReason is absent`: neither call carries `strike`.

`settle-auctions.usecase.spec.ts`: a declined close charge calls `fallBackFrom` with `strikeReason: 'payment_failed'`. `resolve-payment-actions.usecase.spec.ts`: `expire` passes `strikeReason: 'sca_abandoned'`. `resolve-stuck-settlement.usecase.spec.ts`: `fallBackFrom` is called without `strikeReason`. `settle-auctions.usecase.db.spec.ts` (Prisma mocked): `handOver` and `markPaymentFailed` call `recordBidderStrike` after both CAS updates succeed and only when `strike` is present; when a CAS fails (`Rollback`), the recorder is not called. `failWithoutWinner` (`failedBidId: null`) never records.

Integration (`settle-auctions.usecase.db.int.spec.ts`): after `markPaymentFailed` with a strike the `bidder_strikes` row exists with the bid's bidder; if the bid flip CAS fails, no strike row remains (rollback together).

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/auctions/usecases/settle-auctions src/auctions/usecases/resolve-payment-actions src/auctions/usecases/resolve-stuck-settlement`
Expected: FAIL on the new cases.

- [ ] **Step 3: Implement**

`runner-up-fallback.ts`: add `strikeReason?: BidderStrikeReason` to `FallbackInput`. In `fallBack` and `exhaust`, derive once:

```ts
const strike = input.strikeReason === undefined ? undefined : { bidderId: failedBid.bidderId, reason: input.strikeReason };
```

and pass `strike` into `this.db.handOver({... strike })` and `this.db.markPaymentFailed({... strike })`. Extract the derivation into a private method `strikeFor(input: FallbackInput): BidderStrikeCharge | undefined` so `fallBack` and `exhaust` share it.

`settle-auctions.usecase.db.ts`: inject `private readonly strikePolicy: BidderStrikeConfig` in the constructor. In `handOver`, after the `failed`, `promoted`, and `auction` CAS checks (the last `Rollback` guard), add:

```ts
        if (handOver.strike !== undefined) {
          await recordBidderStrike(
            tx,
            { bidderId: handOver.strike.bidderId, auctionId: handOver.auctionId, reason: handOver.strike.reason },
            this.strikePolicy,
          );
        }
```

In `markPaymentFailed`, add the same block after the `flipped.count !== 1` guard, using `failed.strike` and `failed.auctionId`. Read both methods in full first and keep the block as the last statement inside the transaction callback so a recorder error rolls everything back.

`settle-auctions.usecase.ts` `fail`: `this.fallback.fallBackFrom({ settlement, failedBid, failedCharge, strikeReason: BIDDER_STRIKE_REASON.PAYMENT_FAILED })`. `resolve-payment-actions.usecase.ts` `expire`: add `strikeReason: BIDDER_STRIKE_REASON.SCA_ABANDONED`. Import `BidderStrikeConfigModule` in the settle module and any module that provides `SettleAuctionsUsecaseDb` (grep `SettleAuctionsUsecaseDb` providers; `ResolvePaymentActionsModule` reuses it).

- [ ] **Step 4: Run to confirm pass, then the slice gate**

Run: `npx vitest run src/auctions && npm run test:integration -- src/auctions/usecases/settle-auctions && npm run verify`
Expected: PASS. If an existing spec asserts the exact `handOver` or `markPaymentFailed` arguments and now fails, extend its expectation; `toHaveBeenCalledWith` treats an absent key and `undefined` alike, so only reason-bearing paths change. Stage S3a and stop for `/crit`.

---

# Slice S3b: lost dispute trigger (~200 lines)

### Task 8: Record `dispute_lost` in `uphold` (~200 lines with tests)

**Files:**
- Modify: `src/disputes/usecases/resolve-dispute/resolve-dispute.usecase.db.ts:18-50,181-218` (`ResolveContext`, `UpholdInput`, `findResolveContext` at ~line 67, `uphold`, constructor), `resolve-dispute.usecase.ts` (pass `bidderId`), `resolve-dispute.module.ts` (import `BidderStrikeConfigModule`)
- Test: `resolve-dispute.usecase.spec.ts`, `resolve-dispute.usecase.db.spec.ts`, `resolve-dispute.usecase.db.int.spec.ts`

**Interfaces:**
- Consumes: `recordBidderStrike`, `BidderStrikeConfig`.
- Produces: `ResolveContext.raisedBy: BidderId`; `UpholdInput.bidderId: BidderId`.

- [ ] **Step 1: Failing tests**
  - Usecase: `when staff upholds`, `db.uphold` called with `bidderId` equal to the context `raisedBy`.
  - Db unit: `when the dispute is upheld`, `recordBidderStrike` called with `{ bidderId, auctionId, reason: 'dispute_lost' }` after the auction CAS; `when the auction CAS misses`, not called; `refund` never calls it.
  - Db integration: upheld dispute creates one `bidder_strikes` row for `Dispute.raisedBy`; a blocked uphold (`RefundBlocked`) creates none.

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/disputes/usecases/resolve-dispute`
Expected: FAIL.

- [ ] **Step 3: Implement**

`findResolveContext`: select `raisedBy` on the dispute and return `raisedBy: bidderId(row.raisedBy)` (brand at the db boundary). In `uphold`, after the `auction.count !== 1` guard:

```ts
        await recordBidderStrike(
          tx,
          { bidderId: input.bidderId, auctionId: input.auctionId, reason: BIDDER_STRIKE_REASON.DISPUTE_LOST },
          this.strikePolicy,
        );
```

Inject `private readonly strikePolicy: BidderStrikeConfig` into `ResolveDisputeUsecaseDb`.

- [ ] **Step 4: Run to confirm pass, then the slice gate**

Run: `npx vitest run src/disputes && npm run test:integration -- src/disputes && npm run verify`
Expected: PASS. Stage S3b and stop for `/crit`.

---

# Slice S4a: staff list and remove strike (~400 lines)

### Task 9: Read model, reverse usecase, controller, module (~400 lines with tests)

**Files:**
- Create: `src/bidders/bidder-strike.db.ts` (+ `.spec.ts`), `src/bidders/bidder-strike.service.ts` (+ `.spec.ts`), `src/bidders/staff-bidder-strike.controller.ts` (+ `.spec.ts`), `src/bidders/bidder-strikes.module.ts`, `src/bidders/dto/bidder-id-params.dto.ts`, `src/bidders/dto/bidder-strike-id-params.dto.ts`, `src/bidders/usecases/reverse-bidder-strike/{reverse-bidder-strike-input.ts, reverse-bidder-strike.usecase.ts, reverse-bidder-strike.usecase.db.ts, reverse-bidder-strike.module.ts}` (+ unit and integration specs)
- Modify: `src/app.module.ts` (import `BidderStrikesModule`), `src/staff-audit/staff-audit.coverage.spec.ts` only if it keeps an explicit allow-list

**Interfaces:**
- Consumes: `BidderStrikeConfig`, `activeStrikeWhere`, `isBidderBanned`, `BAN_REASON_STRIKE_LIMIT`, `BidderStrikeId`.
- Produces:

```ts
export type BidderStrikeListItem = { id: BidderStrikeId; reason: string; auctionId: AuctionId | null; createdAt: Date; reversedAt: Date | null };
export type BidderStrikeList = {
  strikes: BidderStrikeListItem[];
  activeCount: number;
  ban: { isBanned: boolean; bannedAt: Date | null; banExpiresAt: Date | null; banReason: string | null };
  thresholds: { tempBanThreshold: number; permanentBanThreshold: number; tempBanDays: number; expiryDays: number };
};
BidderStrikeService.listStrikes(bidderId: BidderId): Promise<BidderStrikeList>
BidderStrikeService.reverseStrike(strikeId: BidderStrikeId, staffId: StaffId): Promise<void>
ReverseBidderStrikeUsecase.execute(input: { strikeId: BidderStrikeId; staffId: StaffId }): Promise<void>
```

- [ ] **Step 1: Failing tests**

Service: `when the bidder does not exist` rejects `bidder_not_found`; `when the bidder exists` returns strikes, `activeCount`, ban block with `isBanned` computed by `isBidderBanned` (temporary expired gives false), and the config thresholds. Reverse usecase (mirror `reverse-strike.usecase.spec.ts`): `not_found` gives `bidder_strike_not_found`, `already_reversed` gives `bidder_strike_already_reversed`, `reversed` logs the lift when `unbanned`. Controller: `StaffGuard` applied (metadata check as in `staff-strike.controller.spec.ts`), `@StaffAudited({ action: 'bidder_strike.reverse', targetType: 'bidder_strike', targetParam: 'strikeId' })` metadata present, reverse returns `undefined` (204). Reverse db integration: reversing sets `reversed_at` and `reversed_by`; reversing twice gives `already_reversed`; reversing the strike that brought a `strike_limit` ban below the temporary threshold clears the ban columns; the same reversal leaves a `manual` ban untouched; a reversal leaving the count at or above the threshold keeps the ban.

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/bidders/bidder-strike.service.spec.ts src/bidders/staff-bidder-strike.controller.spec.ts src/bidders/usecases/reverse-bidder-strike`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement**

`ReverseBidderStrikeUsecaseDb.reverse` mirrors `src/trust/usecases/reverse-strike/reverse-strike.usecase.db.ts` with these differences: lock the row with `SELECT "banned_at", "ban_expires_at", "ban_reason" FROM "bidders" WHERE "id" = ${bidderId} FOR UPDATE`; CAS is `updateMany({ where: { id, reversedAt: null }, data: { reversedAt, reversedBy } })`; recount is `tx.bidderStrike.count({ where: activeStrikeWhere(bidderId, at, this.policy) })`; lift when the ban is active now, `ban_reason === BAN_REASON_STRIKE_LIMIT` and `activeCount < this.policy.tempBanThreshold`:

```ts
await tx.bidder.update({ where: { id: strike.bidderId }, data: { bannedAt: null, banExpiresAt: null, banReason: null } });
```

Outcome type: `{ status: 'not_found' } | { status: 'already_reversed' } | { status: 'reversed'; activeCount: number; unbanned: boolean }`.

`BidderStrikeDb`: `findSummary(bidderId)` (select `bannedAt`, `banExpiresAt`, `banReason`; null if no bidder), `findByBidder(bidderId)` ordered by `createdAt desc` with `bidderStrikeId()` and `auctionId()` brand constructors, `countActive(bidderId, now, policy)` using `activeStrikeWhere`.

`BidderStrikeService` (no ORM import): `listStrikes` calls the three db methods, throws `NotFoundError('bidder_not_found')` with a `warn` log when the summary is null, and composes `BidderStrikeList`. `reverseStrike` delegates to the usecase.

Controller (mirror `StaffStrikeController`):

```ts
@Controller('staff')
@UseGuards(StaffGuard)
export class StaffBidderStrikeController {
  constructor(private readonly service: BidderStrikeService) {}

  @Get('bidders/:bidderId/strikes')
  @Header('Cache-Control', 'no-store')
  list(@Param() params: BidderIdParamsDto): Promise<BidderStrikeList> {
    return this.service.listStrikes(params.bidderId);
  }

  @StaffAudited({ action: 'bidder_strike.reverse', targetType: 'bidder_strike', targetParam: 'strikeId' })
  @Post('bidder-strikes/:strikeId/reverse')
  @HttpCode(204)
  reverse(@CurrentStaffId() staffId: StaffId, @Param() params: BidderStrikeIdParamsDto): Promise<void> {
    return this.service.reverseStrike(params.strikeId, staffId);
  }
}
```

DTOs mirror `strike-id-params.dto.ts` with `bidderId()` and `bidderStrikeId()` transforms. `BidderStrikesModule` imports `AuthModule`? Copy the imports of `TrustModule` that `StaffGuard` needs (`StaffAuthModule`), plus `BidderStrikeConfigModule` and `ReverseBidderStrikeModule`; provides `BidderStrikeService`, `BidderStrikeDb`. Use a separate module rather than `BiddersModule` to avoid a `StaffAuthModule` cycle.

- [ ] **Step 4: Run to confirm pass, then the slice gate**

Run: `npx vitest run src/bidders src/staff-audit && npm run test:integration -- src/bidders/usecases/reverse-bidder-strike && npm run verify`
Expected: PASS including the staff-audit coverage spec. Stage S4a and stop for `/crit`.

---

# Slice S4b: manual ban, unban, runbook (~380 lines)

### Task 10: Ban and unban usecases, routes, runbook (~380 lines with tests)

**Files:**
- Create: `src/bidders/usecases/ban-bidder/{ban-bidder-input.ts, ban-bidder.usecase.ts, ban-bidder.usecase.db.ts, ban-bidder.module.ts}`, `src/bidders/usecases/unban-bidder/{unban-bidder-input.ts, unban-bidder.usecase.ts, unban-bidder.usecase.db.ts, unban-bidder.module.ts}`, `src/bidders/dto/ban-bidder-body.dto.ts` (+ unit and integration specs for each)
- Modify: `src/bidders/bidder-strike.service.ts`, `src/bidders/staff-bidder-strike.controller.ts`, `src/bidders/bidder-strikes.module.ts`, their specs, `docs/runbooks/strikes-and-bans.md`

**Interfaces:**
- Consumes: `BAN_REASON_MANUAL`, `isBidderBanned`, `BidderStrikeService` (Task 9).
- Produces:

```ts
BidderStrikeService.ban(bidderId: BidderId, staffId: StaffId, input: { durationDays?: number }): Promise<void>
BidderStrikeService.unban(bidderId: BidderId, staffId: StaffId): Promise<void>
BanBidderBodyDto { durationDays?: number; reason?: string }
```

- [ ] **Step 1: Failing tests**

DTO: `durationDays` 0 and 366 rejected, 1 and 365 accepted, absent accepted; `reason` over 500 characters rejected. Ban usecase: `when the bidder does not exist` gives `bidder_not_found`; `when durationDays is absent` db called with `banExpiresAt: null`; `when durationDays is 7` db called with `banExpiresAt` seven days after `now`; always `banReason: 'manual'`; overwrites an existing ban. Unban usecase: `when the bidder has no active ban` gives `bidder_not_banned` (expired temporary counts as not banned); `when banned` clears `bannedAt`, `banExpiresAt`, `banReason` and does not touch `bidder_strikes`. Controller: both routes under `StaffGuard`; audit metadata `{ action: 'bidder.ban', targetType: 'bidder', targetParam: 'bidderId', bodyFields: ['durationDays', 'reason'] }` and `{ action: 'bidder.unban', targetType: 'bidder', targetParam: 'bidderId' }`; both return 204. Integration: a manual ban blocks `PlaceBidUsecase` until unbanned (one end-to-end case via the db layer).

- [ ] **Step 2: Run to confirm failure**

Run: `npx vitest run src/bidders/usecases/ban-bidder src/bidders/usecases/unban-bidder src/bidders/staff-bidder-strike.controller.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`BanBidderBodyDto` with class-validator:

```ts
export class BanBidderBodyDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
```

`BanBidderUsecase.execute({ bidderId, staffId, durationDays })`: compute `banExpiresAt` from a single `new Date()`; call `db.ban({ bidderId, bannedAt: now, banExpiresAt, banReason: BAN_REASON_MANUAL })`, which returns `false` when `updateMany({ where: { id } })` matches nothing; the usecase maps that to `NotFoundError('bidder_not_found')` with a `warn` log; on success log at `log` level `Bidder ${bidderId} banned by ${staffId} (${permanent or N days})`. `UnbanBidderUsecase.execute`: `db.findBan(bidderId)` (null when no bidder) then `isBidderBanned` gate, else `ConflictError('bidder_not_banned')`; `db.clearBan(bidderId)`. Service methods delegate. Controller adds:

```ts
  @StaffAudited({ action: 'bidder.ban', targetType: 'bidder', targetParam: 'bidderId', bodyFields: ['durationDays', 'reason'] })
  @Post('bidders/:bidderId/ban')
  @HttpCode(204)
  ban(@CurrentStaffId() staffId: StaffId, @Param() params: BidderIdParamsDto, @Body() body: BanBidderBodyDto): Promise<void> {
    return this.service.ban(params.bidderId, staffId, { durationDays: body.durationDays });
  }

  @StaffAudited({ action: 'bidder.unban', targetType: 'bidder', targetParam: 'bidderId' })
  @Post('bidders/:bidderId/unban')
  @HttpCode(204)
  unban(@CurrentStaffId() staffId: StaffId, @Param() params: BidderIdParamsDto): Promise<void> {
    return this.service.unban(params.bidderId, staffId);
  }
```

Import both usecase modules in `BidderStrikesModule`.

- [ ] **Step 4: Runbook**

Append a "Bidder strikes and bans" section to `docs/runbooks/strikes-and-bans.md`: the four env vars and defaults (copy the spec section 3 table), the reason codes and what triggers each, the four staff routes with a curl example each (`Authorization: Bearer <staff token>`), that temporary bans lapse lazily (columns remain as history), that unban keeps strikes, the evasion limitation (new email and card), and a SQL snippet to count a bidder's active strikes:

```sql
SELECT count(*) FROM bidder_strikes
WHERE bidder_id = '<id>' AND reversed_at IS NULL AND created_at > now() - interval '180 days';
```

- [ ] **Step 5: Run to confirm pass, then the slice gate**

Run: `npx vitest run src/bidders src/staff-audit && npm run test:integration -- src/bidders && npm run verify`
Expected: PASS. Stage S4b and stop for `/crit`.

---

## Self-review

- Spec coverage: ledger and ban columns (S1 T1); ids and reasons (T2, spec D8); thresholds and validation (T3, spec section 3); pure rules including lazy expiry and no downgrade (T4, D3/D4); recorder with lock, idempotency, decay (T5, D4); bid-time enforcement before hold (T6, D5); `payment_failed` and `sca_abandoned` with staff force-fail excluded (T7, D2); `dispute_lost`, `REFUND` excluded (T8, D2); list, remove strike with lift rule (T9, D6/D7); manual ban, unban, runbook (T10, D6/D7, spec section 7). Non-goals and follow-ups are in the spec, section 9.
- Placeholder scan: none. Where a task says "mirror file X", the mirrored file exists and the differences are spelled out. Fixture names in T6 depend on the existing spec and are called out.
- Type consistency: `BanPolicy` fields equal `BidderStrikeConfig` fields (structural pass-through); `recordBidderStrike` input and result names are identical in T5, T7, T8; `BidderStrikeCharge` is defined once in T7; `activeStrikeWhere` is defined in T5 and reused in T9; error codes match the Global Constraints list.
- Known risk: T7 edits a hardened settlement path. Each edit adds one guarded block inside an existing transaction after the existing CAS checks, so existing behaviour is unchanged when `strike` is absent. Review that diff hardest.
