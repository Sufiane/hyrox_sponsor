import { Injectable } from '@nestjs/common';
import type { AuctionOutcome, DisputeStatus } from '@prisma/client';
import type { AuctionId, BidderId, BidId, DisputeId } from '../../../common/ids';
import { bidderId, bidId, disputeId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../common/stripe-ids';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import { PrismaService } from '../../../prisma/prisma.service';

export type RaisingBidder = {
  id: BidderId;
  email: NormalizedEmail;
  tokenVersion: number;
};

export type WonBid = {
  bidId: BidId;
  bidderId: BidderId;
  amountCents: Cents;
};

export type CapturedEscrow = {
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
};

export type OpenDispute = {
  id: DisputeId;
  status: DisputeStatus;
};

export type RaiseContext = {
  outcome: AuctionOutcome;
  wonBid: WonBid | null;
  captured: CapturedEscrow | null;
  openDispute: OpenDispute | null;
};

export type RaiseNotifyContext = {
  zone: string;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
};

export type RaiseInput = {
  auctionId: AuctionId;
  bidderId: BidderId;
  reason: string;
};

export type RaiseOutcome = { created: true; disputeId: DisputeId } | { created: false };

class RaiseMissed extends Error {}

@Injectable()
export class RaiseDisputeUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findBidder(id: BidderId): Promise<RaisingBidder | null> {
    const bidder = await this.prisma.bidder.findUnique({
      where: { id },
      select: { id: true, email: true, tokenVersion: true },
    });

    if (!bidder) {
      return null;
    }

    return { id: bidderId(bidder.id), email: normalizeEmail(bidder.email), tokenVersion: bidder.tokenVersion };
  }

  async findRaiseContext(auctionId: AuctionId): Promise<RaiseContext | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: {
        outcome: true,
        bids: {
          where: { status: 'WON' },
          select: {
            id: true,
            bidderId: true,
            amountCents: true,
            escrowTransactions: {
              where: { type: 'CAPTURED' },
              select: { stripePaymentIntentId: true, amountCents: true },
              take: 1,
            },
          },
          take: 1,
        },
        disputes: {
          where: { status: { in: ['OPEN', 'ARBITRATION'] } },
          select: { id: true, status: true },
          take: 1,
        },
      },
    });

    if (!auction) {
      return null;
    }

    const wonBid = auction.bids[0];
    const capturedRow = wonBid?.escrowTransactions[0];
    const openDispute = auction.disputes[0];

    return {
      outcome: auction.outcome,
      wonBid:
        wonBid === undefined
          ? null
          : { bidId: bidId(wonBid.id), bidderId: bidderId(wonBid.bidderId), amountCents: cents(wonBid.amountCents) },
      captured:
        capturedRow === undefined
          ? null
          : {
              paymentIntentId: stripePaymentIntentId(capturedRow.stripePaymentIntentId),
              amountCents: cents(capturedRow.amountCents),
            },
      openDispute: openDispute === undefined ? null : { id: disputeId(openDispute.id), status: openDispute.status },
    };
  }

  async findNotifyContext(auctionId: AuctionId): Promise<RaiseNotifyContext | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: {
        zone: true,
        raceEntry: {
          select: { race: { select: { name: true } }, athlete: { select: { name: true, email: true } } },
        },
      },
    });

    if (!auction) {
      return null;
    }

    return {
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      athleteName: auction.raceEntry.athlete.name,
      athleteEmail: normalizeEmail(auction.raceEntry.athlete.email),
    };
  }

  async raise(input: RaiseInput): Promise<RaiseOutcome> {
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const auction = await tx.auction.updateMany({
          where: { id: input.auctionId, outcome: { in: ['AWAITING_PROOF', 'PROOF_APPROVED'] } },
          data: { outcome: 'DISPUTED' },
        });

        if (auction.count !== 1) {
          throw new RaiseMissed();
        }

        const dispute = await tx.dispute.create({
          data: { auctionId: input.auctionId, raisedBy: input.bidderId, reason: input.reason, status: 'OPEN' },
          select: { id: true },
        });

        return disputeId(dispute.id);
      });

      return { created: true, disputeId: created };
    } catch (error) {
      if (error instanceof RaiseMissed) {
        return { created: false };
      }

      throw error;
    }
  }
}
