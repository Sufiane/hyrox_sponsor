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

  const clauses: Prisma.AthleteWhereInput[] = [{ name: { startsWith: term.first, mode: 'insensitive' } }];

  if (term.lastInitial != null) {
    clauses.push({ name: { contains: ` ${term.lastInitial}`, mode: 'insensitive' } });
  }

  return clauses;
}

function cursorClauses(after: SearchCursor | null): Prisma.AthleteWhereInput[] {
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
      ...cursorClauses(after),
    ],
  };
}
