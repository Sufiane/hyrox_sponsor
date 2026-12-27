import type { Prisma } from '@prisma/client';
import type { PublicAuctionStatusFilter } from '@hyrox-sponsor/shared/public-auction';
import type { AthleteId, RaceId } from '../common/ids';
import { PUBLIC_ENTRY_BASE } from '../public-results/public-entry-where';
import type { BodyZoneValue } from '../zones/zone-order';
import type { AuctionCursor } from './auction-cursor';
import type { PublicAuctionStatus } from './dto/public-auction-response';

export type AuctionListDir = 'asc' | 'desc';

export type AuctionListFilters = {
  raceId: RaceId | null;
  athleteId: AthleteId | null;
  zone: BodyZoneValue | null;
  statuses: PublicAuctionStatus[];
};

const STATUSES_BY_FILTER: Record<PublicAuctionStatusFilter, PublicAuctionStatus[]> = {
  open: ['OPEN'],
  scheduled: ['SCHEDULED'],
  closed: ['CLOSED'],
};

const DEFAULT_STATUSES: PublicAuctionStatus[] = ['OPEN', 'SCHEDULED'];

export function statusesFor(filter: PublicAuctionStatusFilter | null): PublicAuctionStatus[] {
  if (filter == null) {
    return [...DEFAULT_STATUSES];
  }

  return [...STATUSES_BY_FILTER[filter]];
}

export function dirFor(filter: PublicAuctionStatusFilter | null): AuctionListDir {
  return filter === 'closed' ? 'desc' : 'asc';
}

function cursorClause(after: AuctionCursor, dir: AuctionListDir): Prisma.AuctionWhereInput {
  const compare = dir === 'asc' ? 'gt' : 'lt';

  return {
    OR: [
      { closeAt: { [compare]: after.closeAt } },
      { AND: [{ closeAt: after.closeAt }, { id: { [compare]: after.id } }] },
    ],
  };
}

export function publicAuctionWhere(
  filters: AuctionListFilters,
  after: AuctionCursor | null,
  dir: AuctionListDir,
): Prisma.AuctionWhereInput {
  const clauses: Prisma.AuctionWhereInput[] = [
    {
      raceEntry: {
        ...PUBLIC_ENTRY_BASE,
        ...(filters.raceId == null ? {} : { raceId: filters.raceId }),
        ...(filters.athleteId == null ? {} : { athleteId: filters.athleteId }),
      },
    },
    { status: { in: filters.statuses } },
  ];

  if (filters.zone != null) {
    clauses.push({ zone: filters.zone });
  }

  if (after != null) {
    clauses.push(cursorClause(after, dir));
  }

  return { AND: clauses };
}
