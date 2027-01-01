import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { BidderId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';

export const BIDDER_EXPORT_SELECT = {
  email: true,
  cardBrand: true,
  cardLast4: true,
  createdAt: true,
  bids: {
    orderBy: { placedAt: 'asc' },
    select: {
      amountCents: true,
      placedAt: true,
      status: true,
      auction: {
        select: {
          id: true,
          zone: true,
          raceEntry: { select: { athlete: { select: { name: true } } } },
        },
      },
      escrowTransactions: {
        orderBy: { createdAt: 'asc' },
        select: { type: true, amountCents: true, captureBefore: true, createdAt: true },
      },
    },
  },
} satisfies Prisma.BidderSelect;

export const BIDDER_EXPORT_DISPUTE_SELECT = {
  id: true,
  auctionId: true,
  reason: true,
  status: true,
  resolutionNotes: true,
  createdAt: true,
  resolvedAt: true,
} satisfies Prisma.DisputeSelect;

type BidderExportRow = Prisma.BidderGetPayload<{ select: typeof BIDDER_EXPORT_SELECT }>;
type BidderExportDisputeRow = Prisma.DisputeGetPayload<{ select: typeof BIDDER_EXPORT_DISPUTE_SELECT }>;

export type BidderExportRecord = BidderExportRow & { disputes: BidderExportDisputeRow[] };

@Injectable()
export class BidderExportDb {
  constructor(private readonly prisma: PrismaService) {}

  async load(id: BidderId): Promise<BidderExportRecord | null> {
    const [bidder, disputes] = await Promise.all([
      this.prisma.bidder.findUnique({ where: { id }, select: BIDDER_EXPORT_SELECT }),
      this.prisma.dispute.findMany({
        where: { raisedBy: id },
        orderBy: { createdAt: 'asc' },
        select: BIDDER_EXPORT_DISPUTE_SELECT,
      }),
    ]);

    if (bidder == null) {
      return null;
    }

    return { ...bidder, disputes };
  }
}
