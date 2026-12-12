import { Injectable } from '@nestjs/common';
import { bidId, type AuctionId, type BidId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import {
  stripePaymentIntentId,
  stripePaymentMethodId,
  type StripePaymentIntentId,
  type StripePaymentMethodId,
} from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type RecoverySessionRecord = {
  outcome: string;
  deadlineAt: Date | null;
  paymentIntentId: StripePaymentIntentId | null;
  wonBidId: BidId | null;
  amountCents: Cents | null;
  zone: string;
  raceName: string;
  bidderPaymentMethodId: StripePaymentMethodId | null;
};

@Injectable()
export class OpenPaymentRecoveryUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async loadForSession(auctionId: AuctionId): Promise<RecoverySessionRecord | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: {
        outcome: true,
        paymentActionDeadlineAt: true,
        paymentActionIntentId: true,
        zone: true,
        raceEntry: { select: { race: { select: { name: true } } } },
        bids: {
          where: { status: 'WON' },
          select: { id: true, amountCents: true, bidder: { select: { defaultPaymentMethodId: true } } },
        },
      },
    });

    if (auction === null) {
      return null;
    }

    const won = auction.bids.length === 1 ? auction.bids[0] : null;

    return {
      outcome: auction.outcome,
      deadlineAt: auction.paymentActionDeadlineAt,
      paymentIntentId:
        auction.paymentActionIntentId == null ? null : stripePaymentIntentId(auction.paymentActionIntentId),
      wonBidId: won === null ? null : bidId(won.id),
      amountCents: won === null ? null : cents(won.amountCents),
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      bidderPaymentMethodId:
        won?.bidder.defaultPaymentMethodId == null ? null : stripePaymentMethodId(won.bidder.defaultPaymentMethodId),
    };
  }
}
