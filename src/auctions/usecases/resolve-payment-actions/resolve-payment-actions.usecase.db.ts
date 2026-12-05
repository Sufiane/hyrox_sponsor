import { Injectable } from '@nestjs/common';
import {
  auctionId as toAuctionId,
  bidderId as toBidderId,
  bidId as toBidId,
  type AuctionId,
  type BidderId,
  type BidId,
} from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type AwaitingPayment = {
  auctionId: AuctionId;
  raceDate: Date;
  deadlineAt: Date;
  paymentIntentId: StripePaymentIntentId;
  bid: { bidId: BidId; bidderId: BidderId; amountCents: Cents };
};

@Injectable()
export class ResolvePaymentActionsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findAwaiting(after: AuctionId | null, limit: number): Promise<AuctionId[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        status: 'CLOSED',
        outcome: 'PAYMENT_ACTION_REQUIRED',
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return auctions.map((auction) => toAuctionId(auction.id));
  }

  async loadAwaiting(auctionId: AuctionId): Promise<AwaitingPayment | null> {
    const auction = await this.prisma.auction.findFirst({
      where: {
        id: auctionId,
        status: 'CLOSED',
        outcome: 'PAYMENT_ACTION_REQUIRED',
        paymentActionDeadlineAt: { not: null },
        paymentActionIntentId: { not: null },
      },
      select: {
        paymentActionDeadlineAt: true,
        paymentActionIntentId: true,
        raceEntry: { select: { raceDate: true } },
        bids: { where: { status: 'WON' }, select: { id: true, bidderId: true, amountCents: true } },
      },
    });

    if (!auction || auction.bids.length !== 1) {
      return null;
    }

    const [won] = auction.bids;

    if (auction.paymentActionDeadlineAt === null || auction.paymentActionIntentId === null) {
      return null;
    }

    return {
      auctionId,
      raceDate: auction.raceEntry.raceDate,
      deadlineAt: auction.paymentActionDeadlineAt,
      paymentIntentId: stripePaymentIntentId(auction.paymentActionIntentId),
      bid: { bidId: toBidId(won.id), bidderId: toBidderId(won.bidderId), amountCents: cents(won.amountCents) },
    };
  }
}
