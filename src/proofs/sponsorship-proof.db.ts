import { Injectable } from '@nestjs/common';
import type { BodyZone } from '@prisma/client';
import { SponsorshipProof } from '@prisma/client';
import type { AthleteId, AuctionId } from '../common/ids';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../common/sponsorship-proof-key';
import type { SponsorshipProofStatusCode } from '../common/sponsorship-proof-status';
import { PrismaService } from '../prisma/prisma.service';

export type OwnProofOutcome = 'AWAITING_PROOF' | 'PROOF_APPROVED' | 'FORFEITED_FEE';

export type OwnProofRecord = {
  auctionId: AuctionId;
  outcome: OwnProofOutcome;
  zone: BodyZone;
  raceName: string;
  raceDate: Date;
  proofDeadlineAt: Date;
  processingFeeCents: number | null;
  refundCents: number | null;
  proof: {
    status: SponsorshipProofStatusCode;
    kind: 'PHOTO' | 'VIDEO';
    submittedAt: Date;
    rejectionReason: string | null;
  } | null;
};

export type AwaitingProofRecord = {
  auctionId: AuctionId;
  athleteId: AthleteId;
  athleteName: string;
  raceName: string;
  raceDate: Date;
  zone: BodyZone;
  bibNumber: string | null;
  mediaKey: SponsorshipProofKey;
  mediaKind: SponsorshipProof['mediaKind'];
  contentType: string;
  sizeBytes: number;
  submittedAt: Date;
  proofDeadlineAt: Date;
};

const AWAITING_REVIEW_WHERE = {
  reviewStatus: 'PENDING',
  auction: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { not: null } },
} as const;

@Injectable()
export class SponsorshipProofDb {
  constructor(private readonly prisma: PrismaService) {}

  findByAuctionId(auctionId: AuctionId): Promise<SponsorshipProof | null> {
    return this.prisma.sponsorshipProof.findUnique({ where: { auctionId } });
  }

  async listOwnAwaiting(athleteId: AthleteId, limit: number): Promise<OwnProofRecord[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        outcome: { in: ['AWAITING_PROOF', 'PROOF_APPROVED', 'FORFEITED_FEE'] },
        proofDeadlineAt: { not: null },
        raceEntry: { athleteId },
      },
      orderBy: [{ proofDeadlineAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: {
        id: true,
        outcome: true,
        zone: true,
        proofDeadlineAt: true,
        processingFeeCents: true,
        raceEntry: { select: { raceDate: true, race: { select: { name: true } } } },
        sponsorshipProof: { select: { reviewStatus: true, mediaKind: true, submittedAt: true, rejectionReason: true } },
        bids: {
          where: { status: 'WON' },
          select: {
            escrowTransactions: {
              where: { type: 'REFUNDED' },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: { amountCents: true },
            },
          },
        },
      },
    });

    return auctions.flatMap((auction) => {
      if (auction.proofDeadlineAt == null) {
        return [];
      }

      return [
        {
          auctionId: auction.id as AuctionId,
          outcome: auction.outcome as OwnProofOutcome,
          zone: auction.zone,
          raceName: auction.raceEntry.race.name,
          raceDate: auction.raceEntry.raceDate,
          proofDeadlineAt: auction.proofDeadlineAt,
          processingFeeCents: auction.processingFeeCents,
          refundCents: auction.bids[0]?.escrowTransactions[0]?.amountCents ?? null,
          proof:
            auction.sponsorshipProof == null
              ? null
              : {
                  status: auction.sponsorshipProof.reviewStatus,
                  kind: auction.sponsorshipProof.mediaKind,
                  submittedAt: auction.sponsorshipProof.submittedAt,
                  rejectionReason: auction.sponsorshipProof.rejectionReason,
                },
        },
      ];
    });
  }

  async listAwaitingReview(limit: number): Promise<AwaitingProofRecord[]> {
    const proofs = await this.prisma.sponsorshipProof.findMany({
      where: AWAITING_REVIEW_WHERE,
      orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: {
        auctionId: true,
        mediaKey: true,
        mediaKind: true,
        contentType: true,
        sizeBytes: true,
        submittedAt: true,
        auction: {
          select: {
            zone: true,
            proofDeadlineAt: true,
            raceEntry: {
              select: {
                bibNumber: true,
                raceDate: true,
                athlete: { select: { id: true, name: true } },
                race: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    return proofs.flatMap((proof) => {
      if (proof.auction.proofDeadlineAt == null) {
        return [];
      }

      return [
        {
          auctionId: proof.auctionId as AuctionId,
          athleteId: proof.auction.raceEntry.athlete.id as AthleteId,
          athleteName: proof.auction.raceEntry.athlete.name,
          raceName: proof.auction.raceEntry.race.name,
          raceDate: proof.auction.raceEntry.raceDate,
          zone: proof.auction.zone,
          bibNumber: proof.auction.raceEntry.bibNumber,
          mediaKey: sponsorshipProofKey(proof.mediaKey),
          mediaKind: proof.mediaKind,
          contentType: proof.contentType,
          sizeBytes: proof.sizeBytes,
          submittedAt: proof.submittedAt,
          proofDeadlineAt: proof.auction.proofDeadlineAt,
        },
      ];
    });
  }

  countAwaitingReview(): Promise<number> {
    return this.prisma.sponsorshipProof.count({ where: AWAITING_REVIEW_WHERE });
  }
}
