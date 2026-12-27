import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { athleteId, auctionId, bidderId, bidId, raceId, type AuctionId } from '../common/ids';
import { cents } from '../common/money';
import { publicCountry } from '../athletes/public-country';
import { PrismaService } from '../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../public-results/public-entry-where';
import type { AuctionCursor } from './auction-cursor';
import type { AuctionDetailRecord, AuctionRecord, StandingBid, VisibleBid } from './dto/public-auction-record';
import { publicAuctionWhere, type AuctionListDir, type AuctionListFilters } from './public-auction-where';

export type AuctionPageQuery = {
  filters: AuctionListFilters;
  after: AuctionCursor | null;
  dir: AuctionListDir;
  take: number;
};

const HIDDEN_BID_STATUSES: ('WITHDRAWN' | 'PAYMENT_FAILED')[] = ['WITHDRAWN', 'PAYMENT_FAILED'];

const RECORD_SELECT = {
  id: true,
  zone: true,
  status: true,
  outcome: true,
  openAt: true,
  closeAt: true,
  floorPriceCents: true,
  bids: {
    where: { status: { in: ['LEADING', 'WON'] } },
    select: { id: true, amountCents: true, status: true },
  },
  raceEntry: {
    select: {
      division: true,
      athlete: { select: { id: true, name: true, country: true, countryPublic: true } },
      race: { select: { id: true, name: true, location: true, date: true, timezone: true } },
    },
  },
} satisfies Prisma.AuctionSelect;

type RecordRow = Prisma.AuctionGetPayload<{ select: typeof RECORD_SELECT }>;

function toStandingBids(bids: RecordRow['bids']): StandingBid[] {
  const standing: StandingBid[] = [];

  for (const bid of bids) {
    if (bid.status === 'LEADING' || bid.status === 'WON') {
      standing.push({ id: bidId(bid.id), amountCents: cents(bid.amountCents), status: bid.status });
    }
  }

  return standing;
}

function toRecord(row: RecordRow): AuctionRecord {
  const { athlete, race } = row.raceEntry;

  return {
    id: auctionId(row.id),
    zone: row.zone,
    status: row.status,
    outcome: row.outcome,
    openAt: row.openAt,
    closeAt: row.closeAt,
    floorPriceCents: cents(row.floorPriceCents),
    standingBids: toStandingBids(row.bids),
    athlete: { id: athleteId(athlete.id), name: athlete.name, country: publicCountry(athlete) },
    race: {
      id: raceId(race.id),
      name: race.name,
      location: race.location,
      date: race.date,
      timezone: race.timezone,
      division: row.raceEntry.division,
    },
  };
}

@Injectable()
export class PublicAuctionsDb {
  constructor(private readonly prisma: PrismaService) {}

  async findDetail(id: AuctionId): Promise<AuctionDetailRecord | null> {
    const row = await this.prisma.auction.findFirst({
      where: { id, raceEntry: PUBLIC_ENTRY_BASE },
      select: RECORD_SELECT,
    });

    if (row == null) {
      return null;
    }

    const bids = await this.prisma.bid.findMany({
      where: { auctionId: id, status: { notIn: HIDDEN_BID_STATUSES } },
      orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, bidderId: true, amountCents: true, placedAt: true },
    });

    return {
      ...toRecord(row),
      bids: bids.map((bid): VisibleBid => ({
        id: bidId(bid.id),
        bidderId: bidderId(bid.bidderId),
        amountCents: cents(bid.amountCents),
        placedAt: bid.placedAt,
      })),
    };
  }

  async findPage(query: AuctionPageQuery): Promise<AuctionRecord[]> {
    const rows = await this.prisma.auction.findMany({
      where: publicAuctionWhere(query.filters, query.after, query.dir),
      orderBy: [{ closeAt: query.dir }, { id: query.dir }],
      take: query.take,
      select: RECORD_SELECT,
    });

    return rows.map(toRecord);
  }

  async countVisibleBids(ids: AuctionId[]): Promise<Map<AuctionId, number>> {
    if (ids.length === 0) {
      return new Map();
    }

    const groups = await this.prisma.bid.groupBy({
      by: ['auctionId'],
      where: { auctionId: { in: ids }, status: { notIn: HIDDEN_BID_STATUSES } },
      _count: { _all: true },
    });

    return new Map(groups.map((group) => [auctionId(group.auctionId), group._count._all]));
  }
}
