import type { Prisma } from '@prisma/client';
import {
  RACE_DIVISIONS,
  type AthleteSearchBand,
  type AthleteSearchGender,
  type AthleteSearchRaceWithinDays,
  type RaceDivisionCode,
} from '@hyrox-sponsor/shared/athlete-search';
import type { CountryCode } from '../../common/country-code';
import type { RaceId } from '../../common/ids';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import type { SearchCursor } from './athlete-search-cursor';
import type { SearchTerm } from './search-term';

export type SearchFilters = {
  term: SearchTerm | null;
  raceId: RaceId | null;
  division: RaceDivisionCode | null;
  gender: AthleteSearchGender | null;
  raceWithinDays: AthleteSearchRaceWithinDays | null;
  openOnly: boolean;
  trustBand: AthleteSearchBand | null;
  country: CountryCode | null;
  now: Date;
};

const MS_PER_DAY = 86_400_000;

export function divisionsForGender(gender: AthleteSearchGender): RaceDivisionCode[] {
  const suffix = `_${gender.toUpperCase()}`;

  return RACE_DIVISIONS.filter((division) => division.endsWith(suffix));
}

export function raceWindowEnd(now: Date, days: AthleteSearchRaceWithinDays): Date {
  return new Date(now.getTime() + days * MS_PER_DAY);
}

export function openAuctionWhere(now: Date): Prisma.AuctionWhereInput {
  return { status: 'OPEN', closeAt: { gt: now } };
}

export function publicEntryFilter(filters: SearchFilters): Prisma.RaceEntryWhereInput {
  return {
    ...PUBLIC_ENTRY_BASE,
    ...(filters.raceId == null ? {} : { raceId: filters.raceId }),
    ...(filters.division == null ? {} : { division: filters.division }),
    ...(filters.gender == null ? {} : { AND: [{ division: { in: divisionsForGender(filters.gender) } }] }),
    ...(filters.raceWithinDays == null
      ? {}
      : { raceDate: { gte: filters.now, lte: raceWindowEnd(filters.now, filters.raceWithinDays) } }),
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

function countryClauses(country: CountryCode | null): Prisma.AthleteWhereInput[] {
  if (country == null) {
    return [];
  }

  return [{ countryPublic: true, country }];
}

function cursorClauses(after: SearchCursor | null): Prisma.AthleteWhereInput[] {
  if (after == null || (after.sort !== 'name' && after.sort !== 'sponsored') || after.value == null) {
    return [];
  }

  const compare = after.dir === 'asc' ? 'gt' : 'lt';

  if (typeof after.value === 'string') {
    return [
      { OR: [{ name: { [compare]: after.value } }, { AND: [{ name: after.value }, { id: { [compare]: after.id } }] }] },
    ];
  }

  return [
    {
      OR: [
        { lifetimeSponsorshipCents: { [compare]: after.value } },
        { AND: [{ lifetimeSponsorshipCents: after.value }, { id: { [compare]: after.id } }] },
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
      ...countryClauses(filters.country),
      ...cursorClauses(after),
    ],
  };
}
