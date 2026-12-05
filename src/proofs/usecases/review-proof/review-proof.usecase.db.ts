import { Injectable } from '@nestjs/common';
import type { AuctionOutcome } from '@prisma/client';
import type { AuctionId, StaffId } from '../../../common/ids';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import type { SponsorshipProofStatusCode } from '../../../common/sponsorship-proof-status';
import { PrismaService } from '../../../prisma/prisma.service';

export type ApproveProofInput = {
  auctionId: AuctionId;
  reviewedMediaKey: SponsorshipProofKey;
  reviewerId: StaffId;
  at: Date;
};

export type RejectProofInput = ApproveProofInput & {
  reason: string;
};

export type ProofReviewState = {
  outcome: AuctionOutcome;
  proof: { status: SponsorshipProofStatusCode; mediaKey: SponsorshipProofKey } | null;
};

class ApproveMissed extends Error {}

@Injectable()
export class ReviewProofUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async approve(input: ApproveProofInput): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx): Promise<void> => {
        const proof = await tx.sponsorshipProof.updateMany({
          where: {
            auctionId: input.auctionId,
            reviewStatus: 'PENDING',
            mediaKey: input.reviewedMediaKey,
            auction: { outcome: 'AWAITING_PROOF' },
          },
          data: {
            reviewStatus: 'APPROVED',
            reviewedBy: input.reviewerId,
            reviewedAt: input.at,
            rejectionReason: null,
          },
        });

        if (proof.count !== 1) {
          throw new ApproveMissed();
        }

        const auction = await tx.auction.updateMany({
          where: { id: input.auctionId, outcome: 'AWAITING_PROOF' },
          data: { outcome: 'PROOF_APPROVED' },
        });

        if (auction.count !== 1) {
          throw new ApproveMissed();
        }
      });

      return true;
    } catch (error) {
      if (error instanceof ApproveMissed) {
        return false;
      }

      throw error;
    }
  }

  async reject(input: RejectProofInput): Promise<number> {
    const result = await this.prisma.sponsorshipProof.updateMany({
      where: {
        auctionId: input.auctionId,
        reviewStatus: 'PENDING',
        mediaKey: input.reviewedMediaKey,
        auction: { outcome: 'AWAITING_PROOF' },
      },
      data: {
        reviewStatus: 'REJECTED',
        reviewedBy: input.reviewerId,
        reviewedAt: input.at,
        rejectionReason: input.reason,
      },
    });

    return result.count;
  }

  async findState(id: AuctionId): Promise<ProofReviewState | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id },
      select: { outcome: true, sponsorshipProof: { select: { reviewStatus: true, mediaKey: true } } },
    });

    if (!auction) {
      return null;
    }

    return {
      outcome: auction.outcome,
      proof:
        auction.sponsorshipProof == null
          ? null
          : {
              status: auction.sponsorshipProof.reviewStatus,
              mediaKey: sponsorshipProofKey(auction.sponsorshipProof.mediaKey),
            },
    };
  }
}
