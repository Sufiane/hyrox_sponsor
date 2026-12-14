import { Injectable } from '@nestjs/common';
import { auctionId as toAuctionId, type AuctionId } from '../common/ids';
import type { StripePaymentIntentId } from '../common/stripe-ids';
import { PrismaService } from '../prisma/prisma.service';

export type DisputedAuction = {
  auctionId: AuctionId;
  hasTransfer: boolean;
};

@Injectable()
export class ChargeDisputeDb {
  constructor(private readonly prisma: PrismaService) {}

  async findAuctionByPaymentIntent(paymentIntentId: StripePaymentIntentId): Promise<DisputedAuction | null> {
    const row = await this.prisma.escrowTransaction.findUnique({
      where: { stripePaymentIntentId_type: { stripePaymentIntentId: paymentIntentId, type: 'CAPTURED' } },
      select: { bid: { select: { auctionId: true, auction: { select: { stripeTransferId: true } } } } },
    });

    if (row === null) {
      return null;
    }

    return {
      auctionId: toAuctionId(row.bid.auctionId),
      hasTransfer: row.bid.auction.stripeTransferId !== null,
    };
  }
}
