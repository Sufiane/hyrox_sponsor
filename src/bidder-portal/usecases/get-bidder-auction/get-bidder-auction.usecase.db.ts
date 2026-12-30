import { Injectable } from '@nestjs/common';
import type {
  AuctionOutcome,
  AuctionStatus,
  DisputeStatus,
  Prisma,
  ProofMediaKind,
  ProofReviewStatus,
} from '@prisma/client';
import {
  athleteId,
  auctionId,
  raceId,
  type AthleteId,
  type AuctionId,
  type BidderId,
  type RaceId,
} from '../../../common/ids';
import type { Cents } from '../../../common/money';
import { PrismaService } from '../../../prisma/prisma.service';
import { BID_SELECT, bidsFilter, collectBids } from '../../bidder-portal-bids';
import type { PortalBid } from '../../bidder-portal-record';

export type DetailProof = {
  reviewStatus: ProofReviewStatus;
  submittedAt: Date;
  reviewedAt: Date | null;
  mediaKind: ProofMediaKind;
};

export type DetailDispute = { status: DisputeStatus; createdAt: Date; resolvedAt: Date | null };

export type BidderAuctionDetailRecord = {
  auctionId: AuctionId;
  zone: string;
  status: AuctionStatus;
  outcome: AuctionOutcome;
  closeAt: Date;
  proofDeadlineAt: Date | null;
  athlete: { id: AthleteId; name: string };
  race: { id: RaceId; name: string; location: string; date: Date };
  myBids: PortalBid[];
  standingAmountCents: Cents | null;
  proof: DetailProof | null;
  latestDispute: DetailDispute | null;
};

const AUCTION_SELECT = {
  id: true,
  zone: true,
  status: true,
  outcome: true,
  closeAt: true,
  proofDeadlineAt: true,
  bids: { select: BID_SELECT },
  sponsorshipProof: { select: { reviewStatus: true, submittedAt: true, reviewedAt: true, mediaKind: true } },
  disputes: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, createdAt: true, resolvedAt: true } },
  raceEntry: {
    select: {
      athlete: { select: { id: true, name: true } },
      race: { select: { id: true, name: true, location: true, date: true } },
    },
  },
} satisfies Prisma.AuctionSelect;

@Injectable()
export class GetBidderAuctionUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findBidderAuction(id: AuctionId, bidder: BidderId): Promise<BidderAuctionDetailRecord | null> {
    const row = await this.prisma.auction.findFirst({
      where: { id, bids: { some: { bidderId: bidder, status: { not: 'WITHDRAWN' } } } },
      select: {
        ...AUCTION_SELECT,
        bids: {
          where: bidsFilter(bidder),
          select: BID_SELECT,
        },
      },
    });

    if (!row) {
      return null;
    }

    const { myBids, standingAmountCents } = collectBids(row.bids, bidder);

    myBids.sort((left, right) => right.placedAt.getTime() - left.placedAt.getTime());

    const { athlete, race } = row.raceEntry;

    return {
      auctionId: auctionId(row.id),
      zone: row.zone,
      status: row.status,
      outcome: row.outcome,
      closeAt: row.closeAt,
      proofDeadlineAt: row.proofDeadlineAt,
      athlete: { id: athleteId(athlete.id), name: athlete.name },
      race: { id: raceId(race.id), name: race.name, location: race.location, date: race.date },
      myBids,
      standingAmountCents,
      proof: row.sponsorshipProof,
      latestDispute: row.disputes[0] ?? null,
    };
  }
}
