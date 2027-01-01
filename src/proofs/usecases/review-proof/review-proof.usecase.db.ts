import { Injectable, Logger } from '@nestjs/common';
import type { AuctionOutcome } from '@prisma/client';
import { proofDeadlineAfterRejection } from '../../../auctions/auction-window';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import { ianaTimezone, type IanaTimezone } from '../../../common/iana-timezone';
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

export type ReviewNotifyContext = {
  zone: string;
  raceName: string;
  raceTimezone: IanaTimezone;
  proofDeadlineAt: Date | null;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  bidderEmail: NormalizedEmail | null;
};

class ApproveMissed extends Error {}

class RejectMissed extends Error {}

@Injectable()
export class ReviewProofUsecaseDb {
  private readonly logger = new Logger(ReviewProofUsecaseDb.name);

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
    try {
      const count = await this.prisma.$transaction(async (tx): Promise<number> => {
        const loaded = await tx.auction.findUnique({
          where: { id: input.auctionId },
          select: { proofDeadlineAt: true },
        });

        const proof = await tx.sponsorshipProof.updateMany({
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

        if (proof.count !== 1) {
          throw new RejectMissed();
        }

        if (loaded == null) {
          throw new RejectMissed();
        }

        if (loaded.proofDeadlineAt == null) {
          this.logger.error(`Auction ${input.auctionId} is awaiting proof but has no proof deadline`);
          return proof.count;
        }

        const extended = proofDeadlineAfterRejection(loaded.proofDeadlineAt, input.at);
        const auction = await tx.auction.updateMany({
          where: { id: input.auctionId, outcome: 'AWAITING_PROOF' },
          data: { proofDeadlineAt: extended },
        });

        if (auction.count !== 1) {
          throw new RejectMissed();
        }

        return proof.count;
      });

      return count;
    } catch (error) {
      if (error instanceof RejectMissed) {
        return 0;
      }

      throw error;
    }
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

  async findNotifyContext(id: AuctionId): Promise<ReviewNotifyContext | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id },
      select: {
        zone: true,
        proofDeadlineAt: true,
        raceEntry: {
          select: {
            race: { select: { name: true, timezone: true } },
            athlete: { select: { name: true, email: true } },
          },
        },
        currentLeadingBid: { select: { bidder: { select: { email: true } } } },
      },
    });

    if (!auction) {
      return null;
    }

    const bidder = auction.currentLeadingBid?.bidder;

    return {
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      raceTimezone: ianaTimezone(auction.raceEntry.race.timezone),
      proofDeadlineAt: auction.proofDeadlineAt,
      athleteName: auction.raceEntry.athlete.name,
      athleteEmail: normalizeEmail(auction.raceEntry.athlete.email),
      bidderEmail: bidder == null ? null : normalizeEmail(bidder.email),
    };
  }
}
