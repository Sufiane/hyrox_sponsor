import { Injectable } from '@nestjs/common';
import { auctionId, bidderStrikeId, type AuctionId, type BidderId, type BidderStrikeId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';
import { activeStrikeWhere } from './bidder-strike-recorder.db';
import type { BanPolicy } from './bidder-strike.policy';

export type BidderStrikeListItem = {
  id: BidderStrikeId;
  reason: string;
  auctionId: AuctionId | null;
  createdAt: Date;
  reversedAt: Date | null;
};

export type BidderBanSummary = {
  bannedAt: Date | null;
  banExpiresAt: Date | null;
  banReason: string | null;
};

@Injectable()
export class BidderStrikeDb {
  constructor(private readonly prisma: PrismaService) {}

  findSummary(bidderId: BidderId): Promise<BidderBanSummary | null> {
    return this.prisma.bidder.findUnique({
      where: { id: bidderId },
      select: { bannedAt: true, banExpiresAt: true, banReason: true },
    });
  }

  async findByBidder(bidderId: BidderId): Promise<BidderStrikeListItem[]> {
    const rows = await this.prisma.bidderStrike.findMany({
      where: { bidderId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, reason: true, triggeringAuctionId: true, createdAt: true, reversedAt: true },
    });

    return rows.map((row) => ({
      id: bidderStrikeId(row.id),
      reason: row.reason,
      auctionId: row.triggeringAuctionId === null ? null : auctionId(row.triggeringAuctionId),
      createdAt: row.createdAt,
      reversedAt: row.reversedAt,
    }));
  }

  countActive(bidderId: BidderId, now: Date, policy: Pick<BanPolicy, 'expiryDays'>): Promise<number> {
    return this.prisma.bidderStrike.count({ where: activeStrikeWhere(bidderId, now, policy) });
  }
}
