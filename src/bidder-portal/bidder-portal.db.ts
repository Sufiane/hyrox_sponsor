import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { athleteId, auctionId, bidderId, raceId, type BidderId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';
import { BID_SELECT, bidsFilter, collectBids } from './bidder-portal-bids';
import type { BidderAuctionRecord, BidderAuth } from './bidder-portal-record';

const AUCTION_SELECT = {
  id: true,
  zone: true,
  status: true,
  outcome: true,
  closeAt: true,
  bids: { select: BID_SELECT },
  sponsorshipProof: { select: { reviewStatus: true } },
  disputes: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
  raceEntry: {
    select: {
      athlete: { select: { id: true, name: true } },
      race: { select: { id: true, name: true, date: true } },
    },
  },
} satisfies Prisma.AuctionSelect;

type AuctionRow = Prisma.AuctionGetPayload<{ select: typeof AUCTION_SELECT }>;

function toRecord(row: AuctionRow, id: BidderId): BidderAuctionRecord {
  const { myBids, standingAmountCents } = collectBids(row.bids, id);

  const { athlete, race } = row.raceEntry;

  return {
    auctionId: auctionId(row.id),
    zone: row.zone,
    status: row.status,
    outcome: row.outcome,
    closeAt: row.closeAt,
    athlete: { id: athleteId(athlete.id), name: athlete.name },
    race: { id: raceId(race.id), name: race.name, date: race.date },
    myBids,
    standingAmountCents,
    proofReviewStatus: row.sponsorshipProof?.reviewStatus ?? null,
    latestDisputeStatus: row.disputes[0]?.status ?? null,
  };
}

@Injectable()
export class BidderPortalDb {
  constructor(private readonly prisma: PrismaService) {}

  async findBidderAuth(id: BidderId): Promise<BidderAuth | null> {
    const bidder = await this.prisma.bidder.findUnique({ where: { id }, select: { id: true, tokenVersion: true } });

    if (!bidder) {
      return null;
    }

    return { id: bidderId(bidder.id), tokenVersion: bidder.tokenVersion };
  }

  async listBidderAuctionRows(id: BidderId, limit: number): Promise<BidderAuctionRecord[]> {
    const rows = await this.prisma.auction.findMany({
      where: { bids: { some: { bidderId: id, status: { not: 'WITHDRAWN' } } } },
      orderBy: [{ closeAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        ...AUCTION_SELECT,
        bids: {
          where: bidsFilter(id),
          select: BID_SELECT,
        },
      },
    });

    return rows.map((row) => toRecord(row, id));
  }
}
