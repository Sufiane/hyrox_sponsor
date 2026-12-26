# Public Athlete Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unauthenticated `GET /public/athletes` (search, filter, cursor paging) returning public-safe athlete cards, plus a web page `/athletes` and a home-page quick search.

**Architecture:** New `src/public-athletes/search/` folder in the existing `PublicAthletesModule` (controller, service, db, pure helpers; no usecase). Visibility reuses `PUBLIC_ENTRY_BASE`. Trust scores come from a new batch method in the trust module. A `shared/src/athlete-search.ts` contract pins limits, sorts, divisions and wire types so the web builds in parallel. Web is URL-driven SSR with a GET form, debounced `goto`, and state returned by the loader (never `error()`).

**Tech Stack:** NestJS 12, Prisma 6 (Postgres 16, `mode: 'insensitive'` = ILIKE, no extension), Vitest (`vitest-mock-extended`), class-validator, SvelteKit + Svelte 5 + Tailwind, `@testing-library/svelte`. No new dependencies, so no version pins.

**Spec:** `docs/specs/2026-12-25-public-athlete-search-design.md`. Assumes every decision in spec section 3. If D4 (name matching; owner decided full-name search), D6 or D12 change, stop and re-plan the affected slice.

## Proposed ticket split (stacked or parallel PRs; each independently mergeable, one layer and one actor (public) each)

Total about 2,350 lines with tests and docs, over the ~800 cap, so it is split.

| Slice | Tasks | Layer | Est. lines | Depends on |
|---|---|---|---|---|
| S0 | docs: spec and this plan | docs | ~600 | none |
| C1 | Task 1: shared contract | contract | ~120 | S0 |
| B1 | Tasks 2-3: trust batch | backend | ~220 | S0 |
| B2 | Tasks 4-7: term, cursor, where, search db | backend | ~480 | C1 |
| B3 | Tasks 8-10: DTO, service, controller, wiring, contract spec | backend | ~430 | B1, B2 |
| W1 | Tasks 11-13: api client, XFF, URL state, loader, debounce | web | ~330 | C1 |
| W2 | Tasks 14-18: components, `/athletes` route | web | ~480 | W1 |
| W3 | Task 19: home quick search + nav | web | ~130 | W1 |

Parallelism: C1 and B1 start together. After C1, B2 and W1 run in parallel. B3 after B1+B2. W2 and W3 after W1, parallel to each other and to B-slices (they test against fake fetch and the pinned contract). Deploy order: backend (B3) before W2/W3 reach production; `/athletes` stays unlinked until W3. Follow-ups (spec section 11) are separate Linear tickets, not slices. If any slice passes ~700 lines, cut at the nearest task boundary.

## Global Constraints

- Public, unauthenticated, rate-limited: `@Throttle({ default: { limit: 45, ttl: 60_000 } })`, `Cache-Control: public, max-age=60`.
- Page size: default 20, hard max 50. `q`: 1-50 chars, regex `^[\p{L}\p{M} '.-]+$`. Sorts: `name` (default), `sponsored`.
- Response item keys exactly: `id, displayName, trust{score,band}, lifetimeSponsorshipCents, upcomingRaceCount, hasOpenAuctions`. No email, bib, proof, strike, ban, Stripe, payout fields.
- Visibility = not banned AND at least one `VERIFIED` entry (`PUBLIC_ENTRY_BASE`). Payout-unready athletes are NOT excluded.
- Name matching (owner-decided full-name search, reverses original D4): `q` is split on whitespace into at most 5 tokens; every token must case-insensitively prefix-match some word of the stored name, in any order. Display name stays "First L.".
- Repo style (CLAUDE.md): explicit return types; no single-letter variables; braces and own-line bodies; blank line before `if/for/while/return/throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal: service never imports Prisma (`npm run lint:arch`). Brand casts (`athleteId`, `raceId`, `cents`) only in `*.db.ts`. Pure helpers may import Prisma TYPES only.
- Errors: snake_case codes (`cursor_invalid`, `search_query_invalid`); pure helpers throw the code only and never log.
- Tests: nested `describe` per condition ("when ..."), short `it` titles stating only the outcome, shared setup in that `describe`'s `beforeEach`.
- Conventional commits (`feat(athletes): ...`, `test(...)`, `docs(...)`). Verify before staging: `npm run verify:fast` at repo root. Stage and stop; do not commit without the owner's go-ahead per CLAUDE.md (the `git commit` steps below are for the executor once approved).

---

## Slice C1: shared contract

### Task 1: `shared/src/athlete-search.ts`

**Files:**
- Create: `shared/src/athlete-search.ts`
- Create: `shared/src/athlete-search.spec.ts`
- Create: `src/common/athlete-search-contract.spec.ts`

**Interfaces:**
- Produces (imported by backend as `@hyrox-sponsor/shared/athlete-search`, by web the same way as `floor-price-state.ts` does):
  - `ATHLETE_SEARCH_SORTS: readonly ['name', 'sponsored']`, `type AthleteSearchSort`
  - `DEFAULT_ATHLETE_SEARCH_LIMIT = 20`, `MAX_ATHLETE_SEARCH_LIMIT = 50`, `ATHLETE_SEARCH_QUERY_MAX_LENGTH = 50`
  - `ATHLETE_SEARCH_QUERY_PATTERN: RegExp`
  - `RACE_DIVISIONS: readonly [...12 codes in display order]`, `type RaceDivisionCode`
  - `type AthleteSearchItem`, `type AthleteSearchPage`, `type AthleteSearchBand = 'low' | 'building' | 'good' | 'excellent'`

- [ ] **Step 1: Write the failing specs**

```ts
// shared/src/athlete-search.spec.ts
import {
  ATHLETE_SEARCH_QUERY_PATTERN,
  ATHLETE_SEARCH_SORTS,
  MAX_ATHLETE_SEARCH_LIMIT,
  RACE_DIVISIONS,
} from './athlete-search';

describe('athlete search contract', () => {
  describe('ATHLETE_SEARCH_QUERY_PATTERN', () => {
    it.each(['Sam', "O'Neil", 'Anne-Marie', 'Jose Garcia', 'Zoë', 'J.'])('accepts %s', (value) => {
      expect(ATHLETE_SEARCH_QUERY_PATTERN.test(value)).toBe(true);
    });

    it.each(['%', 'a_b', 'sam1', 'a;b', '<b>'])('rejects %s', (value) => {
      expect(ATHLETE_SEARCH_QUERY_PATTERN.test(value)).toBe(false);
    });
  });

  it('exposes the sorts with name first', () => {
    expect(ATHLETE_SEARCH_SORTS).toEqual(['name', 'sponsored']);
  });

  it('caps the page size at 50', () => {
    expect(MAX_ATHLETE_SEARCH_LIMIT).toBe(50);
  });

  it('lists 12 unique divisions', () => {
    expect(new Set(RACE_DIVISIONS).size).toBe(12);
  });
});
```

```ts
// src/common/athlete-search-contract.spec.ts
import { RaceDivision } from '@prisma/client';
import { RACE_DIVISIONS } from '@hyrox-sponsor/shared/athlete-search';

describe('RACE_DIVISIONS contract', () => {
  describe('when compared with the Prisma RaceDivision enum', () => {
    it('has the same values', () => {
      expect([...RACE_DIVISIONS].sort()).toEqual(Object.keys(RaceDivision).sort());
    });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test --workspace @hyrox-sponsor/shared -- athlete-search` and `npx vitest run src/common/athlete-search-contract.spec.ts`
Expected: FAIL, module `./athlete-search` not found.

- [ ] **Step 3: Implement**

```ts
// shared/src/athlete-search.ts
export const ATHLETE_SEARCH_SORTS = ['name', 'sponsored'] as const;
export type AthleteSearchSort = (typeof ATHLETE_SEARCH_SORTS)[number];

export const DEFAULT_ATHLETE_SEARCH_LIMIT = 20;
export const MAX_ATHLETE_SEARCH_LIMIT = 50;
export const ATHLETE_SEARCH_QUERY_MAX_LENGTH = 50;
export const ATHLETE_SEARCH_QUERY_PATTERN = /^[\p{L}\p{M} '.-]+$/u;

export const RACE_DIVISIONS = [
  'SINGLE_OPEN_MEN',
  'SINGLE_OPEN_WOMEN',
  'SINGLE_PRO_MEN',
  'SINGLE_PRO_WOMEN',
  'DOUBLES_OPEN_MEN',
  'DOUBLES_OPEN_WOMEN',
  'DOUBLES_OPEN_MIXED',
  'DOUBLES_PRO_MEN',
  'DOUBLES_PRO_WOMEN',
  'RELAY_MEN',
  'RELAY_WOMEN',
  'RELAY_MIXED',
] as const;
export type RaceDivisionCode = (typeof RACE_DIVISIONS)[number];

export type AthleteSearchBand = 'low' | 'building' | 'good' | 'excellent';

export type AthleteSearchItem = {
  id: string;
  displayName: string;
  trust: { score: number; band: AthleteSearchBand };
  lifetimeSponsorshipCents: number;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
};

export type AthleteSearchPage = {
  items: AthleteSearchItem[];
  nextCursor: string | null;
};
```

- [ ] **Step 4: Run to verify pass** (same commands). Expected: PASS. Also `npm run typecheck:workspaces`.

- [ ] **Step 5: Commit**

```bash
git add shared/src/athlete-search.ts shared/src/athlete-search.spec.ts src/common/athlete-search-contract.spec.ts
git commit -m "feat(shared): add athlete search contract"
```

---

## Slice B1: trust batch

### Task 2: `TrustSignalsDb.loadSignalsBatch`

**Files:**
- Modify: `src/trust/trust-signals.db.ts`
- Modify: `src/trust/trust-signals.db.spec.ts`
- Modify: `src/trust/trust-signals.db.int.spec.ts`

**Interfaces:**
- Consumes: existing `TrustSignals`, `ACTIVE_STRIKE_FILTER`.
- Produces: `loadSignalsBatch(athleteIds: AthleteId[]): Promise<Map<AthleteId, TrustSignals>>`. Absent athletes are absent from the map. Empty input returns an empty map without querying. Semantics MUST equal `loadSignals`: `verifiedEntries` counts `VERIFIED` entries only; `verifiedResults` counts `VERIFIED` results across ALL the athlete's entries; `completedSponsorships` counts `COMPLETED` auctions across ALL entries; `activeStrikes` uses `ACTIVE_STRIKE_FILTER`.

- [ ] **Step 1: Write failing tests.** In the unit spec add `describe('loadSignalsBatch')` with nested cases: `when ids are empty` (returns empty map, `prisma.athlete.findMany` not called); `when an athlete is missing` (absent from map); `when entries carry results and auctions` (counts reduced correctly). Mock `prisma.athlete.findMany` to return rows of shape below.

```ts
const row = {
  id: 'a1',
  isBanned: false,
  raceEntries: [
    { verificationStatus: 'VERIFIED', raceResult: { status: 'VERIFIED' }, auctions: [{ id: 'x' }] },
    { verificationStatus: 'PENDING', raceResult: null, auctions: [] },
  ],
  strikes: [{ id: 's1' }],
};
// expected signals for a1: { isBanned: false, verifiedEntries: 1, verifiedResults: 1, completedSponsorships: 1, activeStrikes: 1 }
```

In the integration spec seed three athletes with a mix (banned, strikes active and expired, completed and refunded auctions, results of each status, entries of each status) and assert `loadSignalsBatch(ids)` equals `loadSignals(id)` for every id.

- [ ] **Step 2: Run** `npx vitest run src/trust/trust-signals.db.spec.ts` and `npm run test:integration -- trust-signals`. Expected: FAIL (method missing).

- [ ] **Step 3: Implement** (one query, in-memory reduce; page is at most 50 athletes)

```ts
async loadSignalsBatch(athleteIds: AthleteId[]): Promise<Map<AthleteId, TrustSignals>> {
  const signals = new Map<AthleteId, TrustSignals>();

  if (athleteIds.length === 0) {
    return signals;
  }

  const rows = await this.prisma.athlete.findMany({
    where: { id: { in: athleteIds } },
    select: {
      id: true,
      isBanned: true,
      raceEntries: {
        select: {
          verificationStatus: true,
          raceResult: { select: { status: true } },
          auctions: { where: { outcome: 'COMPLETED' }, select: { id: true } },
        },
      },
      strikes: { where: ACTIVE_STRIKE_FILTER, select: { id: true } },
    },
  });

  for (const row of rows) {
    signals.set(athleteId(row.id), {
      isBanned: row.isBanned,
      verifiedEntries: row.raceEntries.filter((entry) => entry.verificationStatus === 'VERIFIED').length,
      verifiedResults: row.raceEntries.filter((entry) => entry.raceResult?.status === 'VERIFIED').length,
      completedSponsorships: row.raceEntries.reduce((total, entry) => total + entry.auctions.length, 0),
      activeStrikes: row.strikes.length,
    });
  }

  return signals;
}
```

Import `athleteId` from `../common/ids` (value import alongside the existing type import). Check `Athlete.strikes` relation name in `prisma/schema.prisma` (it is `strikes`).

- [ ] **Step 4: Run both specs.** Expected: PASS, including the int equality test.
- [ ] **Step 5: Commit** `git commit -m "feat(trust): load trust signals in batch"`

### Task 3: `TrustScoreService.getPublicForAthletes`

**Files:**
- Modify: `src/trust/trust-score.service.ts`, `src/trust/trust-score.service.spec.ts`

**Interfaces:**
- Consumes: `TrustSignalsDb.loadSignalsBatch`, `computeTrustScore`, `bandFor`.
- Produces: `getPublicForAthletes(athleteIds: AthleteId[]): Promise<Map<AthleteId, PublicAthleteTrust>>`. `TrustModule` already exports `TrustScoreService`; no module change.

- [ ] **Step 1: Failing tests** (`describe('getPublicForAthletes')`): `when signals exist` returns `{score, band}` equal to `getPublicForAthlete` for the same signals; `when an athlete has no signals` the id is absent from the map; `when ids are empty` returns an empty map.

```ts
describe('when signals exist for an athlete', () => {
  beforeEach(() => {
    signalsDb.loadSignalsBatch.mockResolvedValue(
      new Map([[id, { isBanned: false, verifiedEntries: 2, verifiedResults: 1, completedSponsorships: 0, activeStrikes: 0 }]]),
    );
  });

  it('returns the public trust', async () => {
    const result = await service.getPublicForAthletes([id]);

    expect(result.get(id)).toEqual({ score: 65, band: 'good' });
  });
});
```

(50 + 2x5 + 1x5 = 65, band `good` from 60.)

- [ ] **Step 2: Run** `npx vitest run src/trust/trust-score.service.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
async getPublicForAthletes(athleteIds: AthleteId[]): Promise<Map<AthleteId, PublicAthleteTrust>> {
  const signals = await this.signalsDb.loadSignalsBatch(athleteIds);
  const trust = new Map<AthleteId, PublicAthleteTrust>();

  for (const [id, athleteSignals] of signals) {
    const breakdown = computeTrustScore(athleteSignals);

    trust.set(id, { score: breakdown.score, band: bandFor(breakdown.score) });
  }

  return trust;
}
```

- [ ] **Step 4: Run.** Expected: PASS. `npm run lint:arch`.
- [ ] **Step 5: Commit** `git commit -m "feat(trust): add batch public trust lookup"`

---

## Slice B2: search db layer

All files in `src/public-athletes/search/`. Specs next to each file.

### Task 4: `search-term.ts`

**Files:** Create `search-term.ts`, `search-term.spec.ts`

**Interfaces:** Produces `type SearchTerm = { tokens: string[] }` and `parseSearchTerm(raw: string | undefined): SearchTerm | null`. Throws `InvalidValueError('search_query_invalid')`.

- [ ] **Step 1: Failing test**

```ts
import { parseSearchTerm } from './search-term';

describe('parseSearchTerm', () => {
  describe('when the query is absent or blank', () => {
    it.each([undefined, '', '   '])('returns null for %j', (raw) => {
      expect(parseSearchTerm(raw)).toBeNull();
    });
  });

  describe('when the query is one token', () => {
    it('returns that token', () => {
      expect(parseSearchTerm('  Sam ')).toEqual({ tokens: ['Sam'] });
    });
  });

  describe('when the query has several tokens', () => {
    it('splits on any whitespace and keeps order', () => {
      expect(parseSearchTerm('kowal   sam')).toEqual({ tokens: ['kowal', 'sam'] });
    });
  });

  describe('when the query has more than five tokens', () => {
    it('rejects it', () => {
      expect(() => parseSearchTerm('a b c d e f')).toThrow('search_query_invalid');
    });
  });

  describe('when the query has disallowed characters', () => {
    it.each(['100%', 'a_b', 'sam1'])('rejects %s', (raw) => {
      expect(() => parseSearchTerm(raw)).toThrow('search_query_invalid');
    });
  });

  describe('when the query is too long', () => {
    it('rejects it', () => {
      expect(() => parseSearchTerm('a'.repeat(51))).toThrow('search_query_invalid');
    });
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/public-athletes/search/search-term.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
import {
  ATHLETE_SEARCH_QUERY_MAX_LENGTH,
  ATHLETE_SEARCH_QUERY_PATTERN,
} from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';

export const SEARCH_TERM_MAX_TOKENS = 5;

export type SearchTerm = { tokens: string[] };

export function parseSearchTerm(raw: string | undefined): SearchTerm | null {
  const tokens = (raw ?? '').split(/\s+/).filter((token) => token !== '');

  if (tokens.length === 0) {
    return null;
  }

  const joined = tokens.join(' ');

  if (
    tokens.length > SEARCH_TERM_MAX_TOKENS ||
    joined.length > ATHLETE_SEARCH_QUERY_MAX_LENGTH ||
    !ATHLETE_SEARCH_QUERY_PATTERN.test(joined)
  ) {
    throw new InvalidValueError('search_query_invalid');
  }

  return { tokens };
}
```

- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): parse public search term"`

### Task 5: `athlete-search-cursor.ts`

**Files:** Create `athlete-search-cursor.ts`, `athlete-search-cursor.spec.ts`

**Interfaces:** Produces `type SearchCursor = { sort: AthleteSearchSort; value: string | number; id: AthleteId }`, `encodeSearchCursor(cursor): string`, `decodeSearchCursor(raw: string): SearchCursor` (throws `InvalidValueError('cursor_invalid')`).

- [ ] **Step 1: Failing test** with nested describes: round trip for `name` (string value) and `sponsored` (number value); `when the cursor is not base64 json` throws; `when the sort is unknown` throws; `when value type does not match sort` (string for sponsored) throws; `when id is missing` throws.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
import { ATHLETE_SEARCH_SORTS, type AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';
import { athleteId, type AthleteId } from '../../common/ids';

export type SearchCursor = { sort: AthleteSearchSort; value: string | number; id: AthleteId };

export function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify({ sort: cursor.sort, value: cursor.value, id: cursor.id })).toString('base64url');
}

function isSort(value: unknown): value is AthleteSearchSort {
  return (ATHLETE_SEARCH_SORTS as readonly unknown[]).includes(value);
}

export function decodeSearchCursor(raw: string): SearchCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      sort?: unknown;
      value?: unknown;
      id?: unknown;
    };
    const valueMatchesSort =
      (parsed.sort === 'name' && typeof parsed.value === 'string') ||
      (parsed.sort === 'sponsored' && typeof parsed.value === 'number' && Number.isInteger(parsed.value));

    if (!isSort(parsed.sort) || !valueMatchesSort || typeof parsed.id !== 'string') {
      throw new InvalidValueError('cursor_invalid');
    }

    return { sort: parsed.sort, value: parsed.value as string | number, id: athleteId(parsed.id) };
  } catch {
    throw new InvalidValueError('cursor_invalid');
  }
}
```

- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): add opaque search cursor"`

### Task 6: `athlete-search-where.ts`

**Files:** Create `athlete-search-where.ts`, `athlete-search-where.spec.ts`

**Interfaces:**
- Consumes: `SearchTerm`, `SearchCursor`, `PUBLIC_ENTRY_BASE`.
- Produces:
  - `type SearchFilters = { term: SearchTerm | null; raceId: RaceId | null; division: RaceDivisionCode | null; openOnly: boolean; now: Date }`
  - `openAuctionWhere(now: Date): Prisma.AuctionWhereInput`
  - `publicEntryFilter(filters: SearchFilters): Prisma.RaceEntryWhereInput`
  - `athleteSearchWhere(filters: SearchFilters, after: SearchCursor | null): Prisma.AthleteWhereInput`

- [ ] **Step 1: Failing test**

```ts
describe('athleteSearchWhere', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const base = { term: null, raceId: null, division: null, openOnly: false, now };

  describe('when no filter is set', () => {
    it('requires an unbanned athlete with a public entry', () => {
      expect(athleteSearchWhere(base, null)).toEqual({
        AND: [{ isBanned: false }, { raceEntries: { some: PUBLIC_ENTRY_BASE } }],
      });
    });
  });

  describe('when division, race and open auctions are all set', () => {
    it('applies them to the same entry', () => {
      const where = athleteSearchWhere(
        { ...base, raceId: 'r1' as RaceId, division: 'SINGLE_OPEN_MEN', openOnly: true },
        null,
      );

      expect(where.AND).toContainEqual({
        raceEntries: {
          some: {
            ...PUBLIC_ENTRY_BASE,
            raceId: 'r1',
            division: 'SINGLE_OPEN_MEN',
            auctions: { some: { status: 'OPEN', closeAt: { gt: now } } },
          },
        },
      });
    });
  });

  describe('when a term has several tokens', () => {
    it('requires every token to match a word start case-insensitively', () => {
      const where = athleteSearchWhere({ ...base, term: { tokens: ['kowal', 'sam'] } }, null);

      expect(where.AND).toContainEqual({
        OR: [
          { name: { startsWith: 'kowal', mode: 'insensitive' } },
          { name: { contains: ' kowal', mode: 'insensitive' } },
        ],
      });
      expect(where.AND).toContainEqual({
        OR: [{ name: { startsWith: 'sam', mode: 'insensitive' } }, { name: { contains: ' sam', mode: 'insensitive' } }],
      });
    });
  });

  describe('when a name cursor is given', () => {
    it('continues after the name and id', () => {
      const where = athleteSearchWhere(base, { sort: 'name', value: 'Sam Kay', id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [{ name: { gt: 'Sam Kay' } }, { AND: [{ name: 'Sam Kay' }, { id: { gt: 'a1' } }] }],
      });
    });
  });

  describe('when a sponsored cursor is given', () => {
    it('continues below the amount then by id', () => {
      const where = athleteSearchWhere(base, { sort: 'sponsored', value: 5_000, id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [
          { lifetimeSponsorshipCents: { lt: 5_000 } },
          { AND: [{ lifetimeSponsorshipCents: 5_000 }, { id: { gt: 'a1' } }] },
        ],
      });
    });
  });
});
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
import type { Prisma } from '@prisma/client';
import type { RaceDivisionCode } from '@hyrox-sponsor/shared/athlete-search';
import type { RaceId } from '../../common/ids';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import type { SearchCursor } from './athlete-search-cursor';
import type { SearchTerm } from './search-term';

export type SearchFilters = {
  term: SearchTerm | null;
  raceId: RaceId | null;
  division: RaceDivisionCode | null;
  openOnly: boolean;
  now: Date;
};

export function openAuctionWhere(now: Date): Prisma.AuctionWhereInput {
  return { status: 'OPEN', closeAt: { gt: now } };
}

export function publicEntryFilter(filters: SearchFilters): Prisma.RaceEntryWhereInput {
  return {
    ...PUBLIC_ENTRY_BASE,
    ...(filters.raceId == null ? {} : { raceId: filters.raceId }),
    ...(filters.division == null ? {} : { division: filters.division }),
    ...(filters.openOnly ? { auctions: { some: openAuctionWhere(filters.now) } } : {}),
  };
}

function termClauses(term: SearchTerm | null): Prisma.AthleteWhereInput[] {
  if (term == null) {
    return [];
  }

  return term.tokens.map((token) => ({
    OR: [
      { name: { startsWith: token, mode: 'insensitive' } },
      { name: { contains: ` ${token}`, mode: 'insensitive' } },
    ],
  }));
}

function cursorClause(after: SearchCursor | null): Prisma.AthleteWhereInput[] {
  if (after == null) {
    return [];
  }

  if (typeof after.value === 'string') {
    return [{ OR: [{ name: { gt: after.value } }, { AND: [{ name: after.value }, { id: { gt: after.id } }] }] }];
  }

  return [
    {
      OR: [
        { lifetimeSponsorshipCents: { lt: after.value } },
        { AND: [{ lifetimeSponsorshipCents: after.value }, { id: { gt: after.id } }] },
      ],
    },
  ];
}

export function athleteSearchWhere(filters: SearchFilters, after: SearchCursor | null): Prisma.AthleteWhereInput {
  return {
    AND: [
      { isBanned: false },
      { raceEntries: { some: publicEntryFilter(filters) } },
      ...termClauses(filters.term),
      ...cursorClause(after),
    ],
  };
}
```

- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): build public search where clause"`

### Task 7: `athlete-search.db.ts` (+ int spec)

**Files:** Create `athlete-search.db.ts`, `athlete-search.db.spec.ts`, `athlete-search.db.int.spec.ts`

**Interfaces:**
- Consumes: `athleteSearchWhere`, `openAuctionWhere`, `PUBLIC_ENTRY_BASE`, `athleteId()`, `cents()`.
- Produces:
  - `type AthleteSearchRecord = { id: AthleteId; name: string; lifetimeSponsorshipCents: Cents; upcomingRaceCount: number; hasOpenAuctions: boolean }`
  - `type SearchQuery = { filters: SearchFilters; after: SearchCursor | null; sort: AthleteSearchSort; take: number }`
  - `AthleteSearchDb.searchAthletes(query: SearchQuery): Promise<AthleteSearchRecord[]>`

- [ ] **Step 1: Failing unit tests** (prisma mock; `prisma.athlete.findMany.mockResolvedValue([...] as never)`): `when sort is name` asserts `orderBy: [{ name: 'asc' }, { id: 'asc' }]`; `when sort is sponsored` asserts `[{ lifetimeSponsorshipCents: 'desc' }, { id: 'asc' }]`; passes `take`; maps `_count.raceEntries` to `upcomingRaceCount` and `raceEntries.length > 0` to `hasOpenAuctions`; brand casts (`id`, `cents`); `where` equals `athleteSearchWhere(filters, after)`.

Int spec (use `createThrowawayDatabase`, `createAthlete`, `createRace`, `createRaceEntry` as in `public-athletes.db.int.spec.ts`; seed auctions with `prisma.auction.create`, look at `src/testing/fixture-utilities.ts` for an auction helper first). Cases, each its own `describe('when ...')`:
  - banned athlete excluded; athlete with only `PENDING`/`REJECTED` entries excluded
  - `q='sam'` returns Sam Kowalski; `q='kow'` returns nothing; `q='sam k'` returns Sam Kowalski; `q='SAM'` case-insensitive
  - division and raceId are applied to ONE entry: athlete with `SINGLE_OPEN_MEN` at race A and `RELAY_MEN` at race B does not match `division=RELAY_MEN&raceId=A`
  - `openOnly` counts `OPEN` with future `closeAt`, ignores `OPEN` with past `closeAt` and `SCHEDULED`
  - `upcomingRaceCount` counts verified future entries only
  - paging: 5 athletes with tied names/cents, `take: 2` repeatedly following the last row as cursor yields all 5 exactly once for BOTH sorts

- [ ] **Step 2: Run** `npx vitest run src/public-athletes/search/athlete-search.db.spec.ts` and `npm run test:integration -- athlete-search`. Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
import { Injectable } from '@nestjs/common';
import type { AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import { athleteId, type AthleteId } from '../../common/ids';
import { cents, type Cents } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import type { SearchCursor } from './athlete-search-cursor';
import { athleteSearchWhere, openAuctionWhere, type SearchFilters } from './athlete-search-where';

export type AthleteSearchRecord = {
  id: AthleteId;
  name: string;
  lifetimeSponsorshipCents: Cents;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
};

export type SearchQuery = {
  filters: SearchFilters;
  after: SearchCursor | null;
  sort: AthleteSearchSort;
  take: number;
};

@Injectable()
export class AthleteSearchDb {
  constructor(private readonly prisma: PrismaService) {}

  async searchAthletes(query: SearchQuery): Promise<AthleteSearchRecord[]> {
    const rows = await this.prisma.athlete.findMany({
      where: athleteSearchWhere(query.filters, query.after),
      orderBy:
        query.sort === 'name'
          ? [{ name: 'asc' }, { id: 'asc' }]
          : [{ lifetimeSponsorshipCents: 'desc' }, { id: 'asc' }],
      take: query.take,
      select: {
        id: true,
        name: true,
        lifetimeSponsorshipCents: true,
        _count: {
          select: { raceEntries: { where: { ...PUBLIC_ENTRY_BASE, raceDate: { gte: query.filters.now } } } },
        },
        raceEntries: {
          where: { ...PUBLIC_ENTRY_BASE, auctions: { some: openAuctionWhere(query.filters.now) } },
          take: 1,
          select: { id: true },
        },
      },
    });

    return rows.map((row) => ({
      id: athleteId(row.id),
      name: row.name,
      lifetimeSponsorshipCents: cents(row.lifetimeSponsorshipCents),
      upcomingRaceCount: row._count.raceEntries,
      hasOpenAuctions: row.raceEntries.length > 0,
    }));
  }
}
```

- [ ] **Step 4: Run both specs.** Expected: PASS. If the `name: 'sam'` ILIKE tests show `%`/`_` handling concerns, they cannot occur: Task 4 rejects those characters before the db is reached.
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): add public athlete search db"`

---

## Slice B3: service, controller, wiring

### Task 8: DTOs and response types

**Files:**
- Create: `src/public-athletes/search/dto/athlete-search-query.dto.ts`, `src/public-athletes/search/dto/athlete-search-response.ts`, `src/public-athletes/search/dto/athlete-search-query.dto.spec.ts`

**Interfaces:**
- Produces `AthleteSearchQueryDto { q?: string; raceId?: RaceId; division?: RaceDivisionCode; hasOpenAuctions?: true; sort: AthleteSearchSort; limit: number; cursor?: string }` and
  `type AthleteSearchItemResponse = { id: AthleteId; displayName: string; trust: PublicAthleteTrust; lifetimeSponsorshipCents: Cents; upcomingRaceCount: number; hasOpenAuctions: boolean }`, `type AthleteSearchResponse = { items: AthleteSearchItemResponse[]; nextCursor: string | null }`.

- [ ] **Step 1: Failing DTO spec** using `plainToInstance` + `validate` (see `src/public-results/dto/public-results-dto.spec.ts` for the exact harness): defaults (`sort='name'`, `limit=20`); `limit=51` and `limit=0` fail; `division=NOPE` fails; `hasOpenAuctions=true` becomes `true`; `hasOpenAuctions=false` fails; `sort=trust` fails; `cursor` of 201 chars fails; `q` of 51 chars fails (length only, charset is the service's job).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
import {
  ATHLETE_SEARCH_QUERY_MAX_LENGTH,
  ATHLETE_SEARCH_SORTS,
  DEFAULT_ATHLETE_SEARCH_LIMIT,
  MAX_ATHLETE_SEARCH_LIMIT,
  RACE_DIVISIONS,
  type AthleteSearchSort,
  type RaceDivisionCode,
} from '@hyrox-sponsor/shared/athlete-search';
import { Transform, Type } from 'class-transformer';
import { Equals, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { raceId, type RaceId } from '../../../common/ids';

const CURSOR_MAX_LENGTH = 200;

export class AthleteSearchQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(ATHLETE_SEARCH_QUERY_MAX_LENGTH)
  q?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? raceId(value) : value))
  @IsString()
  raceId?: RaceId;

  @IsOptional()
  @IsIn(RACE_DIVISIONS)
  division?: RaceDivisionCode;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value))
  @Equals(true)
  hasOpenAuctions?: true;

  @IsOptional()
  @IsIn(ATHLETE_SEARCH_SORTS)
  sort: AthleteSearchSort = 'name';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ATHLETE_SEARCH_LIMIT)
  limit: number = DEFAULT_ATHLETE_SEARCH_LIMIT;

  @IsOptional()
  @IsString()
  @MaxLength(CURSOR_MAX_LENGTH)
  cursor?: string;
}
```

Response file:

```ts
import type { AthleteId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { PublicAthleteTrust } from '../../../trust/dto/public-athlete-trust-response';

export type AthleteSearchItemResponse = {
  id: AthleteId;
  displayName: string;
  trust: PublicAthleteTrust;
  lifetimeSponsorshipCents: Cents;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
};

export type AthleteSearchResponse = { items: AthleteSearchItemResponse[]; nextCursor: string | null };
```

- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): add public search query dto"`

### Task 9: `AthleteSearchService`

**Files:** Create `athlete-search.service.ts`, `athlete-search.service.spec.ts`

**Interfaces:**
- Consumes: `AthleteSearchDb.searchAthletes`, `TrustScoreService.getPublicForAthletes`, `displayName`, `parseSearchTerm`, cursor fns.
- Produces: `AthleteSearchService.search(query: AthleteSearchQueryDto): Promise<AthleteSearchResponse>`.

- [ ] **Step 1: Failing tests** (`vi.useFakeTimers()` + `vi.setSystemTime` for `now`; db and trust via `mockDeep`):
  - `when more than limit rows come back`: returns `limit` items and a `nextCursor` that decodes to the last returned row (`name` sort: value = its name; `sponsored`: its cents)
  - `when rows equal or fewer than limit`: `nextCursor` null
  - `when q has a full name`: db called with `filters.term = { tokens }`
  - `when q is invalid`: rejects `search_query_invalid`, db not called
  - `when cursor sort differs from requested sort`: rejects `cursor_invalid`
  - `when cursor is malformed`: rejects `cursor_invalid`
  - `when trust is missing for a row`: row skipped, warn logged (spy on `Logger.prototype.warn`)
  - `displayName` masking: `Sam Kowalski` becomes `Sam K.`
  - asks db for `limit + 1`

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
import { Injectable, Logger } from '@nestjs/common';
import { InvalidValueError } from '../../common/domain-error';
import { displayName } from '../../public-results/display-name';
import { TrustScoreService } from '../../trust/trust-score.service';
import { decodeSearchCursor, encodeSearchCursor, type SearchCursor } from './athlete-search-cursor';
import { AthleteSearchDb, type AthleteSearchRecord } from './athlete-search.db';
import type { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';
import type { AthleteSearchItemResponse, AthleteSearchResponse } from './dto/athlete-search-response';
import { parseSearchTerm } from './search-term';

@Injectable()
export class AthleteSearchService {
  private readonly logger = new Logger(AthleteSearchService.name);

  constructor(
    private readonly db: AthleteSearchDb,
    private readonly trustScores: TrustScoreService,
  ) {}

  async search(query: AthleteSearchQueryDto): Promise<AthleteSearchResponse> {
    const term = parseSearchTerm(query.q);
    const after = this.decodeCursor(query);
    const rows = await this.db.searchAthletes({
      filters: {
        term,
        raceId: query.raceId ?? null,
        division: query.division ?? null,
        openOnly: query.hasOpenAuctions === true,
        now: new Date(),
      },
      after,
      sort: query.sort,
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const trust = await this.trustScores.getPublicForAthletes(page.map((row) => row.id));
    const items: AthleteSearchItemResponse[] = [];

    for (const row of page) {
      const rowTrust = trust.get(row.id);

      if (rowTrust == null) {
        this.logger.warn(`Athlete ${row.id} vanished while building search results`);
      } else {
        items.push({
          id: row.id,
          displayName: displayName(row.name),
          trust: rowTrust,
          lifetimeSponsorshipCents: row.lifetimeSponsorshipCents,
          upcomingRaceCount: row.upcomingRaceCount,
          hasOpenAuctions: row.hasOpenAuctions,
        });
      }
    }

    return { items, nextCursor: rows.length > query.limit ? this.nextCursor(query, page) : null };
  }

  private decodeCursor(query: AthleteSearchQueryDto): SearchCursor | null {
    if (query.cursor == null) {
      return null;
    }

    const cursor = decodeSearchCursor(query.cursor);

    if (cursor.sort !== query.sort) {
      throw new InvalidValueError('cursor_invalid');
    }

    return cursor;
  }

  private nextCursor(query: AthleteSearchQueryDto, page: AthleteSearchRecord[]): string {
    const last = page[page.length - 1];

    return encodeSearchCursor({
      sort: query.sort,
      value: query.sort === 'name' ? last.name : last.lifetimeSponsorshipCents,
      id: last.id,
    });
  }
}
```

(`page` is non-empty whenever `rows.length > limit >= 1`.)

- [ ] **Step 4: Run.** Expected: PASS. `npm run lint:arch` (service has no Prisma import).
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): add public athlete search service"`

### Task 10: controller, module wiring, contract spec

**Files:**
- Create: `src/public-athletes/search/athlete-search.controller.ts`, `athlete-search.controller.spec.ts`, `athlete-search.contract.spec.ts`
- Modify: `src/public-athletes/public-athletes.module.ts`

**Interfaces:** Produces `GET /public/athletes` via `AthleteSearchController.search(@Query() query): Promise<AthleteSearchResponse>`.

- [ ] **Step 1: Failing tests.**
  - Controller spec: delegates to `service.search(query)`; reads `HEADERS_METADATA` (`Cache-Control: public, max-age=60`) and throttle metadata (`THROTTLER:LIMIT` / `THROTTLER:TTL` keys with the `default` suffix: copy the exact constants used in `public-results.contract.spec.ts` / `public-athlete-trust.contract.spec.ts`) asserting limit 45, ttl 60_000.
  - Contract spec (pattern from `public-athletes.contract.spec.ts`): real service over `mockDeep` db and trust; assert exact key sets (`['items','nextCursor']`, item `['displayName','hasOpenAuctions','id','lifetimeSponsorshipCents','trust','upcomingRaceCount']`, trust `['band','score']`) and `collectKeys(body).filter((key) => forbiddenKey.test(key))` is `[]` with `forbiddenKey = /email|bib|photo|proof|password|stripe|strike|ban(?!d)|reason|isAdult|reviewed|payout|connect|document/i`.
  - Routing test: build a Nest testing module with both controllers (profile + search) and mocked services; `GET /public/athletes` hits search, `GET /public/athletes/abc` hits profile. Use `@nestjs/testing` + global `fetch` against an ephemeral port as in the HYR-31 throttle spec (search `*.spec.ts` for `app.listen(0)` to copy the harness).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**

The DTO import must be a VALUE import (the validation pipe needs the class at runtime):

```ts
import { Controller, Get, Header, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AthleteSearchService } from './athlete-search.service';
import { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';
import type { AthleteSearchResponse } from './dto/athlete-search-response';

@Controller('public/athletes')
export class AthleteSearchController {
  constructor(private readonly service: AthleteSearchService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @Throttle({ default: { limit: 45, ttl: 60_000 } })
  search(@Query() query: AthleteSearchQueryDto): Promise<AthleteSearchResponse> {
    return this.service.search(query);
  }
}
```

Module:

```ts
@Module({
  imports: [TrustModule],
  controllers: [PublicAthletesController, AthleteSearchController],
  providers: [PublicAthletesService, PublicAthletesDb, AthleteSearchService, AthleteSearchDb],
})
export class PublicAthletesModule {}
```

`PublicAthletesModule` is already imported in `AppModule`; no change there.

- [ ] **Step 4: Run** `npx vitest run src/public-athletes` then `npm run verify:fast`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(athletes): expose public athlete search endpoint"`

---

## Slice W1: web data layer

All web paths relative to `web/src/lib/athlete-search/` unless stated. Run web specs with `npm test --workspace web -- <name>`.

### Task 11: api client with client-IP forwarding

**Files:** Create `athlete-search-api.ts`, `athlete-search-api.server.ts`, `athlete-search-api.spec.ts`

**Interfaces:**
- Consumes: `sendJson`, `REQUEST_FAILED`, `ApiResult` from `../results/api-result.ts`; shared types.
- Produces:
  - `type AthleteSearchParams = { q: string; raceId: string | null; division: RaceDivisionCode | null; hasOpenAuctions: boolean; sort: AthleteSearchSort; cursor: string | null }`
  - `interface AthleteSearchApi { search(params: AthleteSearchParams): Promise<ApiResult<AthleteSearchPage>> }`
  - `createAthleteSearchApi(options: { baseUrl: string; fetchImpl?: typeof fetch; clientIp?: string | null }): AthleteSearchApi`
  - server: `publicAthleteSearchApi(fetchImpl: typeof fetch, clientIp: string | null): AthleteSearchApi`

- [ ] **Step 1: Failing tests:** builds `GET {base}/public/athletes?q=sam&division=SINGLE_OPEN_MEN&hasOpenAuctions=true&sort=name&cursor=abc` and OMITS empty `q`, null params, `hasOpenAuctions=false`, default sort is still sent only when not `name`; sets header `X-Forwarded-For` to the IP when given and omits it when null; returns `REQUEST_FAILED` when the body shape is invalid (missing `items`, bad band, non-string id); maps non-ok statuses through (`{ ok:false, status:429 }`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Model on `athlete-profile-api.ts` (type-guard functions `isItem`, `isPage`, `BANDS` list). Build the URL with `new URLSearchParams()` and `set` only for present values. Headers: `const headers: Record<string, string> = options.clientIp == null ? {} : { 'X-Forwarded-For': options.clientIp };` passed in `sendJson(fetchImpl, url, { method: 'GET', headers })`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add public athlete search api client"`

### Task 12: URL state and loader

**Files:** Create `athlete-search-url.ts`, `athlete-search-url.spec.ts`, `athlete-search-loader.ts`, `athlete-search-loader.spec.ts`, `web/src/routes/athletes/+page.server.ts`

**Interfaces:**
- Produces:
  - `parseSearchParams(search: URLSearchParams): AthleteSearchParams` (trims `q` to 50 chars, drops unknown `division`/`sort`, `hasOpenAuctions` true only for `1` or `true`, `cursor` kept only when `<= 200` chars)
  - `buildSearchHref(params: AthleteSearchParams, patch: Partial<AthleteSearchParams>): string` returns `/athletes?...`; any patch other than `cursor` itself resets `cursor` to null; empty/default values omitted
  - `type AthleteSearchStatus = 'ok' | 'rate_limited' | 'invalid' | 'unavailable'`
  - `type AthleteSearchData = { params: AthleteSearchParams; status: AthleteSearchStatus; page: AthleteSearchPage | null }`
  - `loadAthleteSearch(api: AthleteSearchApi, search: URLSearchParams): Promise<AthleteSearchData>` maps 429 to `rate_limited`, 400 to `invalid`, any other failure to `unavailable`; NEVER throws or calls `error()`.
- Route: `export const load: PageServerLoad = ({ fetch, url, getClientAddress }) => loadAthleteSearch(publicAthleteSearchApi(fetch, resolveClientIp(getClientAddress)), url.searchParams);` (import `resolveClientIp` from `../../lib/server/client-ip.ts`).

- [ ] **Step 1: Failing tests:** url parse drops junk and keeps valid; `buildSearchHref` toggling a chip clears the cursor, keeps `q`; round trip parse(build(x)) equals x; loader maps statuses 200/429/400/502 and network failure (`REQUEST_FAILED`) and does not call the API when... (it always calls; no short-circuit).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** per the interface list above.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add athlete search url state and loader"`

### Task 13: debounced navigator

**Files:** Create `debounced-navigator.ts`, `debounced-navigator.spec.ts`

**Interfaces:** Produces `class DebouncedNavigator(delayMs: number, navigate: (value: string) => void, lastNavigated = '')` with `push(value: string): void` and `cancel(): void`; skips `navigate` when `value.trim()` equals the last navigated value.

- [ ] **Step 1: Failing tests** with `vi.useFakeTimers()`: rapid pushes coalesce into one navigate with the last value after `delayMs`; `cancel()` prevents the call; pushing the already-navigated value (trimmed) does nothing; a second distinct value after the first fired navigates again.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**

```ts
export class DebouncedNavigator {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly delayMs: number,
    private readonly navigate: (value: string) => void,
    private lastNavigated: string = '',
  ) {}

  push(value: string): void {
    this.cancel();
    this.timer = setTimeout(() => {
      const trimmed = value.trim();

      this.timer = null;

      if (trimmed !== this.lastNavigated) {
        this.lastNavigated = trimmed;
        this.navigate(trimmed);
      }
    }, this.delayMs);
  }

  cancel(): void {
    if (this.timer != null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
```

`lastNavigated` is a genuinely mutable third parameter (seeded by the caller from the URL's current `q`), the one exception to readonly constructor params. Update the interface line above and the SearchBox task to use `new DebouncedNavigator(350, navigate, params.q)`.

- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add debounced search navigator"`

---

## Slice W2: `/athletes` page

Components in `web/src/lib/athlete-search/`. Every component has a sibling `*.spec.ts` using `render`/`screen` like `ProfileHeader.spec.ts`. Use existing classes from `web/src/lib/ui/ui-classes.ts`; do not invent new colors or tokens.

### Task 14: `AthleteCard.svelte`

**Files:** Create `AthleteCard.svelte`, `AthleteCard.spec.ts`

**Interfaces:** Props `{ athlete: AthleteSearchItem }`. Uses `TrustBadge` (`score`, `band`, `compact`), `formatDollars`/`hasWholeDollars` from `../athletes/format-dollars.ts`, `CARD_CLASS`, `BADGE_BASE_CLASS`, `BADGE_SUCCESS_CLASS`, `FOCUS_RING_CLASS`.

- [ ] **Step 1: Failing tests:** renders one link named by the display name with `href="/athletes/<encoded id>"`; shows `Sponsored $12,500` when cents >= 100 and nothing when 0; `1 upcoming race` vs `2 upcoming races` vs hidden at 0; "Open auctions" badge only when `hasOpenAuctions`; trust badge shows the score.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the card as `<li>` containing a single block `<a class="{CARD_CLASS} flex flex-col gap-2 hover:bg-surface-muted {FOCUS_RING_CLASS}" href={`/athletes/${encodeURIComponent(athlete.id)}`}>` with name (`font-bold`), `TrustBadge compact`, stat line (`text-sm text-ink-soft`) and the badge. Touch target >= 44 px (padding from `CARD_CLASS`).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add athlete search result card"`

### Task 15: `FilterChips.svelte`

**Files:** Create `FilterChips.svelte`, `FilterChips.spec.ts`

**Interfaces:** Props `{ params: AthleteSearchParams }`. Renders `<nav aria-label="Filters">` with a horizontally scrollable `<ul class="flex gap-2 overflow-x-auto">`: an "Open auctions" chip then one chip per `RACE_DIVISIONS` entry (`divisionLabel`). Each chip is an `<a>` to `buildSearchHref(params, patch)`; selected chips have `aria-current="true"` and `SELECTED_CHIP_CLASS`, unselected use `SECONDARY_BUTTON_CLASS` rounded-full. A `raceId` chip "Race filter" with an `aria-label="Remove race filter"` link when `params.raceId` is set. "Clear filters" link when any filter is active.

- [ ] **Step 1: Failing tests:** 13 chips plus none selected by default; selected division chip has `aria-current`; clicking target href toggles (selected chip href removes the param); `cursor` never carried; race chip only with `raceId`; clear link only when active, href `/athletes` (keeping `q`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add athlete search filter chips"`

### Task 16: `SearchBox.svelte`

**Files:** Create `SearchBox.svelte`, `SearchBox.spec.ts`

**Interfaces:** Props `{ params: AthleteSearchParams }`. A `<form method="GET" action="/athletes" role="search">` containing: visible `<label for="athlete-q" class={LABEL_CLASS}>Search athletes by name</label>`, `<input id="athlete-q" type="search" name="q" maxlength={ATHLETE_SEARCH_QUERY_MAX_LENGTH} autocomplete="off" class={INPUT_CLASS}>`, hidden inputs for active `division`, `raceId`, `hasOpenAuctions=true`, `sort` (non-default), a sort `<select name="sort">` (Name, Most sponsored) and a submit button (`PRIMARY_BUTTON_ON_DARK_CLASS`) labelled "Search". On `input` events it feeds `new DebouncedNavigator(350, ..., params.q)`; navigate calls `goto(buildSearchHref(params, { q: value }), { replaceState: true, keepFocus: true, noScroll: true })`. Sort `change` navigates immediately. The navigator is cancelled in `onDestroy`.

- [ ] **Step 1: Failing tests:** form is GET to `/athletes` with a labelled input named `q` prefilled from params; hidden inputs carry active filters; typing then advancing fake timers 350 ms calls the mocked `goto` once with `replaceState`/`keepFocus`/`noScroll` and the built href (mock `$app/navigation`); typing and unmounting before the delay never calls `goto`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add debounced athlete search box"`

### Task 17: `ResultsList.svelte` (states and pagination)

**Files:** Create `ResultsList.svelte`, `ResultsList.spec.ts`

**Interfaces:** Props `{ data: AthleteSearchData; loading: boolean }`.
Behaviors (each a `describe('when ...')` in the spec):
- `status === 'ok'` and items: `<ul aria-busy={loading}>` of `AthleteCard`; list gets `opacity-60` while `loading`; a `role="status"` live region says "Searching..." only while loading.
- `ok` and no items, filters or `q` active: "No athletes match your search." plus a link to `/athletes` ("Clear search and filters").
- `ok` and no items, nothing active: "No athletes are listed yet."
- `rate_limited`: `BANNER_WARN_CLASS` `role="alert"`, "Too many searches. Try again in a minute."
- `invalid`: `BANNER_WARN_CLASS`, "That search could not be understood." with a reset link.
- `unavailable`: `BANNER_DANGER_CLASS` `role="alert"`, "Search is unavailable right now." with a "Try again" link to the current URL.
- `nextCursor != null`: "Next athletes" anchor to `buildSearchHref(params, { cursor })`; when `params.cursor != null`: "Back to first page" anchor to `buildSearchHref(params, { cursor: null })`.

- [ ] **Step 1: Failing tests** for each behavior above.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(web): add athlete search results list states"`

### Task 18: `/athletes` route page

**Files:** Create `web/src/routes/athletes/+page.svelte`, `web/src/routes/athletes/athletes-page.spec.ts`

**Interfaces:** Consumes `data: AthleteSearchData`; `navigating` from `$app/state` for the `loading` prop (`navigating.to?.url.pathname === '/athletes'`).

Markup: `<svelte:head><title>Find athletes | Hyrox Sponsor</title><meta name="robots" content="noindex" /></svelte:head>`; `<main class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">`; hero section `HERO_CLASS` with `EYEBROW_CLASS` "Hyrox Sponsor" and `<h1 class="text-2xl font-black tracking-tight uppercase">Find athletes</h1>` plus `SearchBox`; then `FilterChips`; then `ResultsList`; footer link `LINK_CLASS` to `/results`.

- [ ] **Step 1: Failing page spec** (pattern: `routes/athletes/[athleteId]/athlete-page.spec.ts`): robots `noindex`; one `<h1>`; search form present with `name="q"`; chips present; results render for `ok`; shows the error banner for `unavailable` while the search box is still on screen.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test --workspace web` and `npm run verify:fast`. Expected: PASS. Run the app once against a seeded DB and check 360 px and 1024 px layouts (chips scroll horizontally, no horizontal page scroll, focus rings visible).
- [ ] **Step 5: Commit** `git commit -m "feat(web): add find athletes page"`

---

## Slice W3: home quick search

### Task 19: quick-search form and nav link

**Files:**
- Create: `web/src/lib/athlete-search/QuickSearch.svelte`, `QuickSearch.spec.ts`
- Modify: `web/src/routes/+page.svelte`, `web/src/routes/home-page.spec.ts`

**Interfaces:** `QuickSearch` has no props: `<form action="/athletes" method="GET" role="search">` with a labelled `type="search"` input `name="q"` (`INPUT_CLASS`, `maxlength` from shared) and a submit button. No JS dependency.

- [ ] **Step 1: Failing tests:** `QuickSearch` form is GET to `/athletes` with a labelled `q` input; home page in the anonymous state shows the quick search and a "Find athletes" link to `/athletes`; in the authenticated state the account nav also has a "Find athletes" card link and the quick search; the checking-session state shows neither.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `+page.svelte` place `QuickSearch` inside the `HERO_CLASS` header (anonymous) and below the header (authenticated); add `<a class={CARD_CLASS} href="/athletes">Find athletes</a>` first in the authenticated nav grid and an anchor `LINK_CLASS` next to "Race results" for anonymous.
- [ ] **Step 4: Run** `npm test --workspace web`. Expected: PASS (existing home spec updated).
- [ ] **Step 5: Commit** `git commit -m "feat(web): add athlete quick search to home"`

---

## Self-review

- Spec coverage: D1 route (Task 10), D2 ILIKE (Tasks 6-7), D3 id only (Tasks 7, 14), D4 matching (Tasks 4, 6, 7 int cases), D5 charset (Tasks 1, 4), D6 visibility (Tasks 6, 7), D7 no payout filter (nothing excluded; asserted by absence in where spec), D8 filters on one entry (Tasks 6, 7), D9 open auction clock (Tasks 6, 7), D10 sorts (Tasks 6, 7, 9), D11 trust batch and counts (Tasks 2, 3, 7), D12 throttle and XFF (Tasks 10, 11, 12), D13 cursor (Tasks 5, 9), D14 structure (all B tasks), D15 brands (Task 7 only casts), D16 URL-driven web (Tasks 12, 16, 18), D17 loader statuses (Tasks 12, 17). Section 8 tests are in the task steps. Follow-ups F1-F8 are not tasks by design.
- Known adjustments the executor must handle: confirm the `Athlete.strikes` relation name and the auction fixture helper before Tasks 2 and 7.
- Type consistency: `AthleteSearchParams`, `AthleteSearchData`, `SearchFilters`, `SearchCursor`, `SearchQuery`, `AthleteSearchRecord` are defined once (Tasks 11, 12, 6, 5, 7) and used under the same names later.


## Extension (HYR-89, owner decisions): soonest sort, order, gender, raceWithinDays

Spec decision D17 governs. Order of work and files:

- [x] `shared/src/athlete-search.ts`: `ATHLETE_SEARCH_SORTS` gains `soonest`; new `ATHLETE_SEARCH_ORDERS`, `ATHLETE_SEARCH_GENDERS`, `ATHLETE_SEARCH_RACE_WITHIN_DAYS`, matching types, `defaultOrderFor(sort)`. Web builder codes against these names.
- [x] `athlete-search-cursor.ts`: cursor is `{ sort, order, value: string | number | null, id }`; `soonest` value is an ISO date or `null`.
- [x] `dto/athlete-search-query.dto.ts`: `gender`, `raceWithinDays` (`@IsIn` on the shared constants, numeric transform for the days).
- [x] `athlete-search-where.ts`: `gender` -> `division in divisionsForGender(...)` and `raceWithinDays` -> `raceDate` window on the same entry; keyset operators follow `order`; `soonest` cursors add no Prisma clause.
- [x] `athlete-search.db.ts`: direction-aware `orderBy` for name and sponsored; `soonest` through `$queryRaw` id paging then Prisma hydration (D17). Records gain `nextRaceDate` (populated for `soonest`, else `null`).
- [x] `athlete-search.service.ts`: resolves `order ?? defaultOrderFor(sort)`, rejects cursor sort or order mismatch, builds cursor values per sort.
- [x] Specs: shared, DTO, cursor, where, db unit, service, contract, and db integration (direction, gender, window, soonest ordering, null group last in both directions, paging exactness with ties and the null group in both directions).
- Deferred: trust sort and trust band filter (trust is computed at read time, sorting needs a stored score, see spec F2); country filter (no field, spec F5).

## Extension (HYR-89, owner decisions): `order` -> `dir`, trust and finish sorts

Spec decision D18 governs. Order of work and files:

- [x] `shared/src/athlete-search.ts` first: `ATHLETE_SEARCH_SORTS = name | sponsored | soonest | trust | finish`; `ATHLETE_SEARCH_ORDERS`/`AthleteSearchOrder`/`defaultOrderFor` renamed `ATHLETE_SEARCH_DIRS`/`AthleteSearchDir`/`defaultDirFor` (trust desc, sponsored desc, others asc). Web builder codes against these.
- [x] `athlete-search-cursor.ts`: cursor is `{ sort, dir, value, id }`; `trust` value is an integer 0..100, `finish` value an integer seconds or `null`.
- [x] `dto/athlete-search-query.dto.ts`: `sort` and `dir` are optional strings (max 20 chars); the service rejects unknown values with `sort_invalid` / `dir_invalid`. `order` is no longer accepted.
- [x] `athlete-search.service.ts`: `parseSort`, `parseDir` (default `defaultDirFor(sort)`), `race_required_for_finish_sort`, cursor sort/dir mismatch is `cursor_invalid`, cursor values for trust and finish. Warn log with the readable detail at each throw.
- [x] `athlete-search.db.ts`: `soonest`, `trust`, `finish` share one raw keyset query; exported `trustScoreSql(athleteAlias)` fragment (HYR-90 reuses it for the band filter); records gain `trustScore` and `finishTimeSeconds`.
- [x] `trust/trust-score-policy.ts`: `MIN_SCORE` and `MAX_SCORE` exported so the SQL binds them.
- [x] Specs: shared, cursor, where, DTO, service, db unit, contract (400 codes over http), db integration (trust ordering, SQL vs `computeTrustScore` parity, finish ordering and null group, paging exactness for trust and finish in both directions).
