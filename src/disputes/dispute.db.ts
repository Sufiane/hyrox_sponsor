import { Injectable, Logger } from '@nestjs/common';
import type {
  AuctionOutcome,
  BodyZone,
  Dispute,
  DisputeStatus,
  ProofMediaKind,
  ProofReviewStatus,
} from '@prisma/client';
import type { AuctionId, AthleteId, BidderId, BidId, DisputeId } from '../common/ids';
import { auctionId, athleteId, bidderId, bidId, disputeId } from '../common/ids';
import { cents, type Cents } from '../common/money';
import { normalizeEmail, type NormalizedEmail } from '../common/email';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../common/sponsorship-proof-key';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../common/stripe-ids';
import { PrismaService } from '../prisma/prisma.service';

export type AwaitingArbitrationRecord = {
  disputeId: DisputeId;
  auctionId: AuctionId;
  raisedByBidderId: BidderId;
  reason: string;
  status: DisputeStatus;
  createdAt: Date;
  athleteId: AthleteId;
  athleteName: string;
  raceName: string;
  raceDate: Date;
  zone: BodyZone;
  outcome: AuctionOutcome;
  wonBidAmountCents: Cents;
};

export type DisputeDetailProof = {
  mediaKey: SponsorshipProofKey;
  mediaKind: ProofMediaKind;
  contentType: string;
  reviewStatus: ProofReviewStatus;
  submittedAt: Date;
  reviewedBy: string | null;
  reviewedAt: Date | null;
};

export type DisputeDetail = {
  dispute: Dispute;
  auction: {
    id: AuctionId;
    zone: BodyZone;
    outcome: AuctionOutcome;
    status: 'SCHEDULED' | 'OPEN' | 'CLOSED';
    proofDeadlineAt: Date | null;
    wonBidAmountCents: Cents | null;
  };
  athlete: { id: AthleteId; name: string };
  race: { name: string; raceDate: Date };
  bidder: { id: BidderId; email: NormalizedEmail } | null;
  wonBid: { id: BidId; amountCents: Cents } | null;
  escrow: { stripePaymentIntentId: StripePaymentIntentId; capturedAmountCents: Cents } | null;
  proof: DisputeDetailProof | null;
};

const OPEN_STATUSES: DisputeStatus[] = ['OPEN', 'ARBITRATION'];

@Injectable()
export class DisputeDb {
  private readonly logger = new Logger(DisputeDb.name);

  constructor(private readonly prisma: PrismaService) {}

  findOpenForAuction(auctionId: AuctionId): Promise<Dispute | null> {
    return this.prisma.dispute.findFirst({ where: { auctionId, status: { in: OPEN_STATUSES } } });
  }

  async listAwaitingArbitration(limit: number): Promise<AwaitingArbitrationRecord[]> {
    const disputes = await this.prisma.dispute.findMany({
      where: { status: { in: OPEN_STATUSES }, auction: { bids: { some: { status: 'WON' } } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: {
        id: true,
        auctionId: true,
        raisedBy: true,
        reason: true,
        status: true,
        createdAt: true,
        auction: {
          select: {
            zone: true,
            outcome: true,
            raceEntry: {
              select: {
                raceDate: true,
                athlete: { select: { id: true, name: true } },
                race: { select: { name: true } },
              },
            },
            bids: { where: { status: 'WON' }, select: { amountCents: true }, take: 1 },
          },
        },
      },
    });

    return disputes.flatMap((dispute) => {
      const wonBid = dispute.auction.bids[0];

      if (wonBid === undefined) {
        this.logger.warn(
          `Dispute ${dispute.id} on auction ${dispute.auctionId} has no won bid, dropping from the queue`,
        );

        return [];
      }

      return [
        {
          disputeId: disputeId(dispute.id),
          auctionId: auctionId(dispute.auctionId),
          raisedByBidderId: bidderId(dispute.raisedBy),
          reason: dispute.reason,
          status: dispute.status,
          createdAt: dispute.createdAt,
          athleteId: athleteId(dispute.auction.raceEntry.athlete.id),
          athleteName: dispute.auction.raceEntry.athlete.name,
          raceName: dispute.auction.raceEntry.race.name,
          raceDate: dispute.auction.raceEntry.raceDate,
          zone: dispute.auction.zone,
          outcome: dispute.auction.outcome,
          wonBidAmountCents: cents(wonBid.amountCents),
        },
      ];
    });
  }

  countAwaitingArbitration(): Promise<number> {
    return this.prisma.dispute.count({
      where: { status: { in: OPEN_STATUSES }, auction: { bids: { some: { status: 'WON' } } } },
    });
  }

  async findDetail(id: DisputeId): Promise<DisputeDetail | null> {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id },
      select: {
        id: true,
        auctionId: true,
        raisedBy: true,
        reason: true,
        status: true,
        resolutionNotes: true,
        createdAt: true,
        resolvedAt: true,
        auction: {
          select: {
            id: true,
            zone: true,
            outcome: true,
            status: true,
            proofDeadlineAt: true,
            raceEntry: {
              select: {
                raceDate: true,
                athlete: { select: { id: true, name: true } },
                race: { select: { name: true } },
              },
            },
            bids: {
              where: { status: 'WON' },
              select: {
                id: true,
                amountCents: true,
                bidder: { select: { id: true, email: true } },
                escrowTransactions: {
                  where: { type: 'CAPTURED' },
                  select: { stripePaymentIntentId: true, amountCents: true },
                  take: 1,
                },
              },
              take: 1,
            },
            sponsorshipProof: {
              select: {
                mediaKey: true,
                mediaKind: true,
                contentType: true,
                reviewStatus: true,
                submittedAt: true,
                reviewedBy: true,
                reviewedAt: true,
              },
            },
          },
        },
      },
    });

    if (dispute === null) {
      return null;
    }

    const wonBidRow = dispute.auction.bids[0];
    const capturedRow = wonBidRow?.escrowTransactions[0];
    const proofRow = dispute.auction.sponsorshipProof;

    return {
      dispute: {
        id: dispute.id,
        auctionId: dispute.auctionId,
        raisedBy: dispute.raisedBy,
        reason: dispute.reason,
        status: dispute.status,
        resolutionNotes: dispute.resolutionNotes,
        createdAt: dispute.createdAt,
        resolvedAt: dispute.resolvedAt,
      } as Dispute,
      auction: {
        id: auctionId(dispute.auction.id),
        zone: dispute.auction.zone,
        outcome: dispute.auction.outcome,
        status: dispute.auction.status,
        proofDeadlineAt: dispute.auction.proofDeadlineAt,
        wonBidAmountCents: wonBidRow === undefined ? null : cents(wonBidRow.amountCents),
      },
      athlete: {
        id: athleteId(dispute.auction.raceEntry.athlete.id),
        name: dispute.auction.raceEntry.athlete.name,
      },
      race: { name: dispute.auction.raceEntry.race.name, raceDate: dispute.auction.raceEntry.raceDate },
      bidder:
        wonBidRow === undefined
          ? null
          : { id: bidderId(wonBidRow.bidder.id), email: normalizeEmail(wonBidRow.bidder.email) },
      wonBid: wonBidRow === undefined ? null : { id: bidId(wonBidRow.id), amountCents: cents(wonBidRow.amountCents) },
      escrow:
        capturedRow === undefined
          ? null
          : {
              stripePaymentIntentId: stripePaymentIntentId(capturedRow.stripePaymentIntentId),
              capturedAmountCents: cents(capturedRow.amountCents),
            },
      proof:
        proofRow === null
          ? null
          : {
              mediaKey: sponsorshipProofKey(proofRow.mediaKey),
              mediaKind: proofRow.mediaKind,
              contentType: proofRow.contentType,
              reviewStatus: proofRow.reviewStatus,
              submittedAt: proofRow.submittedAt,
              reviewedBy: proofRow.reviewedBy,
              reviewedAt: proofRow.reviewedAt,
            },
    };
  }

  async claim(id: DisputeId): Promise<boolean> {
    const result = await this.prisma.dispute.updateMany({
      where: { id, status: 'OPEN' },
      data: { status: 'ARBITRATION' },
    });

    return result.count === 1;
  }
}
