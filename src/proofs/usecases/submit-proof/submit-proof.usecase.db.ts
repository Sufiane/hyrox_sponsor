import { Injectable } from '@nestjs/common';
import type { AuctionOutcome } from '@prisma/client';
import type { AthleteId, AuctionId, SponsorshipProofId } from '../../../common/ids';
import { UNIQUE_VIOLATION } from '../../../common/prisma-error-codes';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import type { SponsorshipProofStatusCode } from '../../../common/sponsorship-proof-status';
import { PrismaService } from '../../../prisma/prisma.service';

export type ProofMediaKindCode = 'PHOTO' | 'VIDEO';

export type ExistingProof = {
  id: SponsorshipProofId;
  status: SponsorshipProofStatusCode;
  mediaKey: SponsorshipProofKey;
  submittedAt: Date;
};

export type ProofSubmissionRecord = {
  auctionId: AuctionId;
  outcome: AuctionOutcome;
  proofDeadlineAt: Date | null;
  raceDate: Date;
  athleteId: AthleteId;
  athleteIsBanned: boolean;
  existing: ExistingProof | null;
};

export type CreateProofInput = {
  auctionId: AuctionId;
  mediaKey: SponsorshipProofKey;
  mediaKind: ProofMediaKindCode;
  contentType: string;
  sizeBytes: number;
  at: Date;
};

export type ReplaceProofInput = {
  id: SponsorshipProofId;
  expectedSubmittedAt: Date;
  mediaKey: SponsorshipProofKey;
  mediaKind: ProofMediaKindCode;
  contentType: string;
  sizeBytes: number;
  at: Date;
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === UNIQUE_VIOLATION;
}

@Injectable()
export class SubmitProofUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findForSubmission(id: AuctionId): Promise<ProofSubmissionRecord | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id },
      select: {
        outcome: true,
        proofDeadlineAt: true,
        raceEntry: { select: { raceDate: true, athleteId: true, athlete: { select: { isBanned: true } } } },
        sponsorshipProof: { select: { id: true, reviewStatus: true, mediaKey: true, submittedAt: true } },
      },
    });

    if (!auction) {
      return null;
    }

    return {
      auctionId: id,
      outcome: auction.outcome,
      proofDeadlineAt: auction.proofDeadlineAt,
      raceDate: auction.raceEntry.raceDate,
      athleteId: auction.raceEntry.athleteId as AthleteId,
      athleteIsBanned: auction.raceEntry.athlete.isBanned,
      existing:
        auction.sponsorshipProof == null
          ? null
          : {
              id: auction.sponsorshipProof.id as SponsorshipProofId,
              status: auction.sponsorshipProof.reviewStatus,
              mediaKey: sponsorshipProofKey(auction.sponsorshipProof.mediaKey),
              submittedAt: auction.sponsorshipProof.submittedAt,
            },
    };
  }

  async createProof(input: CreateProofInput): Promise<boolean> {
    try {
      await this.prisma.sponsorshipProof.create({
        data: {
          auctionId: input.auctionId,
          mediaKey: input.mediaKey,
          mediaKind: input.mediaKind,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          submittedAt: input.at,
        },
      });

      return true;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return false;
      }

      throw error;
    }
  }

  async replaceProof(input: ReplaceProofInput): Promise<number> {
    const result = await this.prisma.sponsorshipProof.updateMany({
      where: { id: input.id, submittedAt: input.expectedSubmittedAt, reviewStatus: { in: ['PENDING', 'REJECTED'] } },
      data: {
        mediaKey: input.mediaKey,
        mediaKind: input.mediaKind,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        reviewStatus: 'PENDING',
        rejectionReason: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: input.at,
      },
    });

    return result.count;
  }
}
