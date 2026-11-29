import { Injectable } from '@nestjs/common';
import { Bidder } from '@prisma/client';
import type { BidderId } from '../../../common/ids';
import { stripeCustomerId, type StripeCustomerId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type ReissueBidderRecord = Omit<Bidder, 'stripeCustomerId'> & { stripeCustomerId: StripeCustomerId | null };

@Injectable()
export class ReissueBidderTokenUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: BidderId): Promise<ReissueBidderRecord | null> {
    const bidder = await this.prisma.bidder.findUnique({ where: { id } });

    if (bidder === null) {
      return null;
    }

    return {
      ...bidder,
      stripeCustomerId: bidder.stripeCustomerId == null ? null : stripeCustomerId(bidder.stripeCustomerId),
    };
  }
}
