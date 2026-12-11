import { Injectable } from '@nestjs/common';
import type { AuctionOutcome, Prisma } from '@prisma/client';
import { bidId as toBidId, type AuctionId, type BidderId, type BidId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type ReconcileBidStatus = 'LEADING' | 'OUTBID' | 'WITHDRAWN' | 'WON' | 'LOST' | 'PAYMENT_FAILED';

export type ReconcileAuctionOutcome = 'PAYMENT_PENDING' | 'PAYMENT_ACTION_REQUIRED' | 'OTHER';

export type LedgerEntryType = 'AUTHORIZED' | 'VOIDED' | 'CAPTURED' | 'REFUNDED' | 'FAILED';

export type BidFacts = {
  bidId: BidId;
  bidStatus: ReconcileBidStatus;
  auctionOutcome: ReconcileAuctionOutcome;
  capturedIntentId: StripePaymentIntentId | null;
};

export type IntentLedger = BidFacts & { types: LedgerEntryType[]; authorizedCents: Cents };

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

function toAuctionOutcome(outcome: AuctionOutcome): ReconcileAuctionOutcome {
  if (outcome === 'PAYMENT_PENDING' || outcome === 'PAYMENT_ACTION_REQUIRED') {
    return outcome;
  }

  return 'OTHER';
}

function toBidFacts(bid: BidRow): BidFacts {
  const captured = bid.escrowTransactions[0];

  return {
    bidId: toBidId(bid.id),
    bidStatus: bid.status,
    auctionOutcome: toAuctionOutcome(bid.auction.outcome),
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
      select: { type: true, amountCents: true, bidId: true },
    });
    const first = rows[0];

    if (first === undefined) {
      return null;
    }

    const facts = await this.findBid(toBidId(first.bidId));

    if (facts === null) {
      return null;
    }

    const authorized = rows.find((row) => row.type === 'AUTHORIZED') ?? first;

    return { ...facts, types: rows.map((row) => row.type), authorizedCents: cents(authorized.amountCents) };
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
