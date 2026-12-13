import { Injectable } from '@nestjs/common';
import type { BodyZone, Prisma } from '@prisma/client';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import {
  athleteId as toAthleteId,
  auctionId as toAuctionId,
  bidId as toBidId,
  bidderId as toBidderId,
  type AthleteId,
  type AuctionId,
  type BidId,
  type BidderId,
} from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { STRIKE_REASON } from '../../../common/strike-reason';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';
import { toNewBan, type NewBan } from '../../../trust/new-ban';
import { recordStrike } from '../../../trust/strike-recorder.db';

export type ExpireAthlete = { athleteId: AthleteId; name: string; email: NormalizedEmail };

export type ExpireBidder = { bidderId: BidderId; email: NormalizedEmail };

export type ExpireTarget = {
  auctionId: AuctionId;
  attempt: number;
  zone: BodyZone;
  raceName: string;
  proofDeadlineAt: Date;
  athlete: ExpireAthlete;
  bidder: ExpireBidder | null;
  wonBid: { bidId: BidId; amountCents: Cents } | null;
  captured: { paymentIntentId: StripePaymentIntentId; amountCents: Cents } | null;
};

export type RemindTarget = {
  auctionId: AuctionId;
  zone: BodyZone;
  raceName: string;
  proofDeadlineAt: Date;
  athlete: ExpireAthlete;
};

export type MarkExpiredResult = { moved: false } | { moved: true; ban: NewBan | null };

export type MarkExpiredInput = {
  auctionId: AuctionId;
  refund: { bidId: BidId; paymentIntentId: StripePaymentIntentId; amountCents: Cents } | null;
  processingFeeCents: Cents;
  refundCents: Cents;
  athleteId: AthleteId;
  deadlineAt: Date;
  claimedAt: Date;
};

const expireSelect = {
  id: true,
  expiryAttempts: true,
  proofDeadlineAt: true,
  zone: true,
  raceEntry: {
    select: {
      race: { select: { name: true } },
      athlete: { select: { id: true, name: true, email: true } },
    },
  },
  bids: {
    where: { status: 'WON' },
    orderBy: { id: 'asc' },
    take: 1,
    select: {
      id: true,
      amountCents: true,
      bidder: { select: { id: true, email: true } },
      escrowTransactions: {
        where: { type: 'CAPTURED' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { stripePaymentIntentId: true, amountCents: true },
      },
    },
  },
} satisfies Prisma.AuctionSelect;

const remindSelect = {
  id: true,
  zone: true,
  proofDeadlineAt: true,
  raceEntry: {
    select: {
      race: { select: { name: true } },
      athlete: { select: { id: true, name: true, email: true } },
    },
  },
} satisfies Prisma.AuctionSelect;

function expiryLeaseFree(staleBefore: Date): Prisma.AuctionWhereInput {
  return { OR: [{ expiryClaimedAt: null }, { expiryClaimedAt: { lte: staleBefore } }] };
}

function proofMissing(): Prisma.AuctionWhereInput {
  return {
    OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }],
  };
}

@Injectable()
export class ExpireProofsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findExpirable(now: Date, staleBefore: Date, after: AuctionId | null, limit: number): Promise<ExpireTarget[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { lte: now },
        AND: [expiryLeaseFree(staleBefore), proofMissing()],
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: expireSelect,
      orderBy: { id: 'asc' },
      take: limit,
    });

    return auctions.map((auction) => this.toExpireTarget(auction));
  }

  async loadExpireTarget(auctionId: AuctionId): Promise<ExpireTarget | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: expireSelect,
    });

    if (auction === null) {
      return null;
    }

    return this.toExpireTarget(auction);
  }

  async findRemindable(now: Date, remindBefore: Date, after: AuctionId | null, limit: number): Promise<RemindTarget[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { gt: now, lte: remindBefore },
        proofReminderSentAt: null,
        ...proofMissing(),
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: remindSelect,
      orderBy: { id: 'asc' },
      take: limit,
    });

    return auctions.map((auction) => ({
      auctionId: toAuctionId(auction.id),
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      proofDeadlineAt: auction.proofDeadlineAt as Date,
      athlete: this.toExpireAthlete(auction.raceEntry.athlete),
    }));
  }

  async claim(auctionId: AuctionId, now: Date, staleBefore: Date): Promise<boolean> {
    const claimed = await this.prisma.auction.updateMany({
      where: { id: auctionId, outcome: 'AWAITING_PROOF', ...expiryLeaseFree(staleBefore) },
      data: { expiryClaimedAt: now, expiryAttempts: { increment: 1 } },
    });

    return claimed.count === 1;
  }

  async claimReminder(auctionId: AuctionId, now: Date): Promise<boolean> {
    const claimed = await this.prisma.auction.updateMany({
      where: { id: auctionId, outcome: 'AWAITING_PROOF', proofReminderSentAt: null },
      data: { proofReminderSentAt: now },
    });

    return claimed.count === 1;
  }

  markExpired(input: MarkExpiredInput): Promise<MarkExpiredResult> {
    return this.prisma.$transaction(async (tx): Promise<MarkExpiredResult> => {
      const moved = await tx.auction.updateMany({
        where: {
          id: input.auctionId,
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: input.deadlineAt,
          expiryClaimedAt: input.claimedAt,
        },
        data: {
          outcome: 'FORFEITED_FEE',
          processingFeeCents: input.processingFeeCents,
          expiryClaimedAt: null,
        },
      });

      if (moved.count !== 1) {
        return { moved: false };
      }

      if (input.refund !== null) {
        await tx.escrowTransaction.createMany({
          data: [
            {
              bidId: input.refund.bidId,
              stripePaymentIntentId: input.refund.paymentIntentId,
              type: 'REFUNDED',
              amountCents: input.refund.amountCents,
            },
          ],
          skipDuplicates: true,
        });
      }

      const strike = await recordStrike(tx, {
        athleteId: input.athleteId,
        auctionId: input.auctionId,
        reason: STRIKE_REASON.PROOF_MISSED_DEADLINE,
      });

      return { moved: true, ban: toNewBan(strike) };
    });
  }

  private toExpireTarget(auction: Prisma.AuctionGetPayload<{ select: typeof expireSelect }>): ExpireTarget {
    const wonBid = auction.bids[0];
    const captured = wonBid?.escrowTransactions[0];
    const bidderRow = wonBid?.bidder;

    return {
      auctionId: toAuctionId(auction.id),
      attempt: auction.expiryAttempts,
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      proofDeadlineAt: auction.proofDeadlineAt as Date,
      athlete: this.toExpireAthlete(auction.raceEntry.athlete),
      bidder:
        bidderRow === null || bidderRow === undefined
          ? null
          : { bidderId: toBidderId(bidderRow.id), email: normalizeEmail(bidderRow.email) },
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

  private toExpireAthlete(athleteRow: { id: string; name: string; email: string }): ExpireAthlete {
    return {
      athleteId: toAthleteId(athleteRow.id),
      name: athleteRow.name,
      email: normalizeEmail(athleteRow.email),
    };
  }
}
