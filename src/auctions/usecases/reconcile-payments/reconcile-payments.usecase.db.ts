import { Injectable } from '@nestjs/common';
import type { AuctionOutcome, BidStatus, EscrowTransactionType, Prisma } from '@prisma/client';
import { bidId as toBidId, type AuctionId, type BidderId, type BidId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type BidFacts = {
  bidId: BidId;
  bidStatus: BidStatus;
  auctionOutcome: AuctionOutcome;
  capturedIntentId: StripePaymentIntentId | null;
};

export type IntentLedger = BidFacts & { types: EscrowTransactionType[]; authorizedCents: Cents };

const bidSelect = {
  id: true,
  status: true,
  auction: { select: { outcome: true } },
  escrowTransactions: {
    where: { type: 'CAPTURED' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { stripePaymentIntentId: true },
    take: 1,
  },
} satisfies Prisma.BidSelect;

type BidRow = Prisma.BidGetPayload<{ select: typeof bidSelect }>;

function toBidFacts(bid: BidRow): BidFacts {
  const captured = bid.escrowTransactions[0];

  return {
    bidId: toBidId(bid.id),
    bidStatus: bid.status,
    auctionOutcome: bid.auction.outcome,
    capturedIntentId: captured === undefined ? null : stripePaymentIntentId(captured.stripePaymentIntentId),
  };
}

@Injectable()
export class ReconcilePaymentsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findByIntent(paymentIntentId: StripePaymentIntentId): Promise<IntentLedger | null> {
    const rows = await this.prisma.escrowTransaction.findMany({
      where: { stripePaymentIntentId: paymentIntentId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { type: true, amountCents: true, bid: { select: bidSelect } },
    });
    const first = rows[0];

    if (first === undefined) {
      return null;
    }

    const authorized = rows.find((row) => row.type === 'AUTHORIZED') ?? first;

    return {
      ...toBidFacts(first.bid),
      types: rows.map((row) => row.type),
      authorizedCents: cents(authorized.amountCents),
    };
  }

  async findBid(bidId: BidId): Promise<BidFacts | null> {
    const bid = await this.prisma.bid.findUnique({ where: { id: bidId }, select: bidSelect });

    return bid === null ? null : toBidFacts(bid);
  }

  async originExists(auctionId: AuctionId, bidderId: BidderId): Promise<boolean> {
    const [auctions, bidders] = await Promise.all([
      this.prisma.auction.count({ where: { id: auctionId } }),
      this.prisma.bidder.count({ where: { id: bidderId } }),
    ]);

    return auctions === 1 && bidders === 1;
  }
}
