import { Injectable } from '@nestjs/common';
import { recordBidderStrike } from '../../../bidders/bidder-strike-recorder.db';
import { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import type { AuctionOutcome, DisputeStatus } from '@prisma/client';
import type { AthleteId, AuctionId, BidderId, BidId, DisputeId } from '../../../common/ids';
import { athleteId, auctionId, bidderId, bidId, disputeId } from '../../../common/ids';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import { cents, type Cents } from '../../../common/money';
import type { SponsorshipProofStatusCode } from '../../../common/sponsorship-proof-status';
import { STRIKE_REASON } from '../../../common/strike-reason';
import {
  stripePaymentIntentId,
  stripeTransferId,
  type StripePaymentIntentId,
  type StripeTransferId,
} from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';
import { toNewBan, type NewBan } from '../../../trust/new-ban';
import { recordStrike } from '../../../trust/strike-recorder.db';

export type ResolveContext = {
  disputeId: DisputeId;
  status: DisputeStatus;
  auctionId: AuctionId;
  athleteId: AthleteId;
  raisedBy: BidderId;
  athleteName: string;
  athleteEmail: string;
  zone: string;
  raceName: string;
  bidderEmail: NormalizedEmail | null;
  outcome: AuctionOutcome;
  transferId: StripeTransferId | null;
  wonBid: { bidId: BidId; amountCents: Cents } | null;
  captured: { paymentIntentId: StripePaymentIntentId; amountCents: Cents } | null;
  hasRefunded: boolean;
  proofStatus: SponsorshipProofStatusCode | null;
};

export type RefundInput = {
  disputeId: DisputeId;
  auctionId: AuctionId;
  athleteId: AthleteId;
  bidId: BidId;
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  resolutionNotes: string | null;
  at: Date;
};

export type UpholdInput = {
  disputeId: DisputeId;
  auctionId: AuctionId;
  bidderId: BidderId;
  outcome: 'PROOF_APPROVED' | 'AWAITING_PROOF';
  paymentIntentId: StripePaymentIntentId | null;
  resolutionNotes: string | null;
  at: Date;
};

export type RefundOutcome = { resolved: true; ban: NewBan | null } | { resolved: false };

export type ResolvedOutcome = { resolved: true } | { resolved: false; blocked?: boolean };

class ResolveMissed extends Error {}

class RefundBlocked extends Error {}

const ACTIONABLE_STATUSES: DisputeStatus[] = ['OPEN', 'ARBITRATION'];

@Injectable()
export class ResolveDisputeUsecaseDb {
  constructor(
    private readonly prisma: PrismaService,
    private readonly strikePolicy: BidderStrikeConfig,
  ) {}

  async findResolveContext(id: DisputeId): Promise<ResolveContext | null> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        raisedBy: true,
        auctionId: true,
        auction: {
          select: {
            outcome: true,
            zone: true,
            raceEntry: {
              select: {
                athleteId: true,
                athlete: { select: { name: true, email: true } },
                race: { select: { name: true } },
              },
            },
            stripeTransferId: true,
            bids: {
              where: { status: 'WON' },
              select: {
                id: true,
                amountCents: true,
                bidder: { select: { email: true } },
                escrowTransactions: {
                  where: { type: { in: ['CAPTURED', 'REFUNDED'] } },
                  select: { stripePaymentIntentId: true, amountCents: true, type: true },
                },
              },
              take: 1,
            },
            sponsorshipProof: { select: { reviewStatus: true } },
          },
        },
      },
    });

    if (dispute === null) {
      return null;
    }

    const wonBidRow = dispute.auction.bids[0];
    const escrowRows = wonBidRow?.escrowTransactions ?? [];
    const capturedRow =
      escrowRows.find((row) => (row as { type?: string }).type === undefined || row.type === 'CAPTURED') ?? null;
    const hasRefunded = escrowRows.some((row) => row.type === 'REFUNDED');
    const proofRow = dispute.auction.sponsorshipProof;

    return {
      disputeId: disputeId(dispute.id),
      status: dispute.status,
      auctionId: auctionId(dispute.auctionId),
      athleteId: athleteId(dispute.auction.raceEntry.athleteId),
      raisedBy: bidderId(dispute.raisedBy),
      athleteName: dispute.auction.raceEntry.athlete.name,
      athleteEmail: dispute.auction.raceEntry.athlete.email,
      zone: dispute.auction.zone,
      raceName: dispute.auction.raceEntry.race.name,
      bidderEmail: wonBidRow === undefined ? null : normalizeEmail(wonBidRow.bidder.email),
      outcome: dispute.auction.outcome,
      transferId: dispute.auction.stripeTransferId == null ? null : stripeTransferId(dispute.auction.stripeTransferId),
      wonBid:
        wonBidRow === undefined ? null : { bidId: bidId(wonBidRow.id), amountCents: cents(wonBidRow.amountCents) },
      captured:
        capturedRow === null
          ? null
          : {
              paymentIntentId: stripePaymentIntentId(capturedRow.stripePaymentIntentId),
              amountCents: cents(capturedRow.amountCents),
            },
      hasRefunded,
      proofStatus: proofRow === null ? null : proofRow.reviewStatus,
    };
  }

  async refund(input: RefundInput): Promise<RefundOutcome> {
    try {
      return await this.prisma.$transaction(async (tx): Promise<RefundOutcome> => {
        const dispute = await tx.dispute.updateMany({
          where: { id: input.disputeId, status: { in: ACTIONABLE_STATUSES } },
          data: { status: 'RESOLVED_REFUND', resolutionNotes: input.resolutionNotes, resolvedAt: input.at },
        });

        if (dispute.count !== 1) {
          throw new ResolveMissed();
        }

        await tx.escrowTransaction.createMany({
          data: [
            {
              bidId: input.bidId,
              stripePaymentIntentId: input.paymentIntentId,
              type: 'REFUNDED',
              amountCents: input.amountCents,
            },
          ],
          skipDuplicates: true,
        });

        const auction = await tx.auction.updateMany({
          where: { id: input.auctionId, outcome: 'DISPUTED' },
          data: { outcome: 'REFUNDED' },
        });

        if (auction.count !== 1) {
          throw new ResolveMissed();
        }

        const strike = await recordStrike(tx, {
          athleteId: input.athleteId,
          auctionId: input.auctionId,
          reason: STRIKE_REASON.DISPUTE_REFUNDED,
        });

        return { resolved: true, ban: toNewBan(strike) };
      });
    } catch (error) {
      if (error instanceof ResolveMissed) {
        return { resolved: false };
      }

      throw error;
    }
  }

  async uphold(input: UpholdInput): Promise<ResolvedOutcome> {
    try {
      await this.prisma.$transaction(async (tx): Promise<void> => {
        const dispute = await tx.dispute.updateMany({
          where: { id: input.disputeId, status: { in: ACTIONABLE_STATUSES } },
          data: { status: 'RESOLVED_UPHELD', resolutionNotes: input.resolutionNotes, resolvedAt: input.at },
        });

        if (dispute.count !== 1) {
          throw new ResolveMissed();
        }

        if (input.paymentIntentId !== null) {
          const refunded = await tx.escrowTransaction.count({
            where: { stripePaymentIntentId: input.paymentIntentId, type: 'REFUNDED' },
          });

          if (refunded > 0) {
            throw new RefundBlocked();
          }
        }

        const auction = await tx.auction.updateMany({
          where: { id: input.auctionId, outcome: 'DISPUTED' },
          data: { outcome: input.outcome },
        });

        if (auction.count !== 1) {
          throw new ResolveMissed();
        }

        await recordBidderStrike(
          tx,
          { bidderId: input.bidderId, auctionId: input.auctionId, reason: BIDDER_STRIKE_REASON.DISPUTE_LOST },
          this.strikePolicy,
        );
      });

      return { resolved: true };
    } catch (error) {
      if (error instanceof RefundBlocked) {
        return { resolved: false, blocked: true };
      }

      if (error instanceof ResolveMissed) {
        return { resolved: false };
      }

      throw error;
    }
  }
}
