import { Injectable } from '@nestjs/common';
import type { BodyZone, Prisma } from '@prisma/client';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import {
  athleteId as toAthleteId,
  auctionId as toAuctionId,
  bidId as toBidId,
  type AthleteId,
  type AuctionId,
  type BidId,
} from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import {
  stripeConnectAccountId as toStripeConnectAccountId,
  stripePaymentIntentId,
  type StripeConnectAccountId,
  type StripePaymentIntentId,
  type StripeTransferId,
} from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type PayoutAthlete = {
  athleteId: AthleteId;
  name: string;
  email: NormalizedEmail;
  emailVerifiedAt: Date | null;
  isBanned: boolean;
  connectAccountId: StripeConnectAccountId | null;
  detailsSubmitted: boolean;
  payoutsEnabled: boolean;
};

export type PayoutWonBid = { bidId: BidId; amountCents: Cents };

export type PayoutCapturedEscrow = { paymentIntentId: StripePaymentIntentId; amountCents: Cents };

export type PayoutTarget = {
  auctionId: AuctionId;
  attempt: number;
  zone: BodyZone;
  raceName: string;
  athlete: PayoutAthlete;
  wonBid: PayoutWonBid | null;
  captured: PayoutCapturedEscrow | null;
};

export type MarkCompletedInput = {
  auctionId: AuctionId;
  athleteId: AthleteId;
  commissionCents: Cents;
  lifetimeIncrementCents: Cents;
  stripeTransferId: StripeTransferId;
  paidOutAt: Date;
};

const payoutSelect = {
  id: true,
  payoutAttempts: true,
  zone: true,
  raceEntry: {
    select: {
      race: { select: { name: true } },
      athlete: {
        select: {
          id: true,
          name: true,
          email: true,
          emailVerifiedAt: true,
          isBanned: true,
          stripeConnectAccountId: true,
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      },
    },
  },
  bids: {
    where: { status: 'WON' },
    orderBy: { id: 'asc' },
    take: 1,
    select: {
      id: true,
      amountCents: true,
      escrowTransactions: {
        where: { type: 'CAPTURED' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { stripePaymentIntentId: true, amountCents: true },
      },
    },
  },
} satisfies Prisma.AuctionSelect;

function payoutLeaseFree(staleBefore: Date): Prisma.AuctionWhereInput {
  return { OR: [{ payoutClaimedAt: null }, { payoutClaimedAt: { lte: staleBefore } }] };
}

function eligibleAthlete(): Prisma.AthleteWhereInput {
  return {
    emailVerifiedAt: { not: null },
    isBanned: false,
    stripeConnectAccountId: { not: null },
    stripeConnectDetailsSubmitted: true,
    stripeConnectPayoutsEnabled: true,
  };
}

@Injectable()
export class PayoutAuctionsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findDue(staleBefore: Date, after: AuctionId | null, limit: number): Promise<AuctionId[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        status: 'CLOSED',
        outcome: 'PROOF_APPROVED',
        ...payoutLeaseFree(staleBefore),
        raceEntry: { athlete: eligibleAthlete() },
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return auctions.map((auction) => toAuctionId(auction.id));
  }

  async claim(auctionId: AuctionId, now: Date, staleBefore: Date): Promise<boolean> {
    const claimed = await this.prisma.auction.updateMany({
      where: {
        id: auctionId,
        status: 'CLOSED',
        outcome: 'PROOF_APPROVED',
        ...payoutLeaseFree(staleBefore),
        raceEntry: { athlete: eligibleAthlete() },
      },
      data: { payoutClaimedAt: now, payoutAttempts: { increment: 1 } },
    });

    return claimed.count === 1;
  }

  async releaseClaim(auctionId: AuctionId): Promise<void> {
    await this.prisma.auction.updateMany({
      where: { id: auctionId },
      data: { payoutClaimedAt: null },
    });
  }

  async loadPayout(auctionId: AuctionId): Promise<PayoutTarget | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: payoutSelect,
    });

    if (auction === null) {
      return null;
    }

    const wonBid = auction.bids[0];
    const captured = wonBid?.escrowTransactions[0];
    const athleteRow = auction.raceEntry.athlete;

    return {
      auctionId,
      attempt: auction.payoutAttempts,
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      athlete: {
        athleteId: toAthleteId(athleteRow.id),
        name: athleteRow.name,
        email: normalizeEmail(athleteRow.email),
        emailVerifiedAt: athleteRow.emailVerifiedAt,
        isBanned: athleteRow.isBanned,
        connectAccountId:
          athleteRow.stripeConnectAccountId === null
            ? null
            : toStripeConnectAccountId(athleteRow.stripeConnectAccountId),
        detailsSubmitted: athleteRow.stripeConnectDetailsSubmitted,
        payoutsEnabled: athleteRow.stripeConnectPayoutsEnabled,
      },
      wonBid: wonBid === undefined ? null : { bidId: toBidId(wonBid.id), amountCents: cents(wonBid.amountCents) },
      captured:
        captured === undefined
          ? null
          : {
              paymentIntentId: stripePaymentIntentId(captured.stripePaymentIntentId),
              amountCents: cents(captured.amountCents),
            },
    };
  }

  markCompleted(input: MarkCompletedInput): Promise<boolean> {
    return this.prisma.$transaction(async (tx): Promise<boolean> => {
      const moved = await tx.auction.updateMany({
        where: { id: input.auctionId, status: 'CLOSED', outcome: 'PROOF_APPROVED' },
        data: {
          outcome: 'COMPLETED',
          commissionCents: input.commissionCents,
          stripeTransferId: input.stripeTransferId,
          paidOutAt: input.paidOutAt,
          payoutClaimedAt: null,
        },
      });

      if (moved.count !== 1) {
        return false;
      }

      await tx.athlete.update({
        where: { id: input.athleteId },
        data: { lifetimeSponsorshipCents: { increment: input.lifetimeIncrementCents } },
      });

      return true;
    });
  }
}
