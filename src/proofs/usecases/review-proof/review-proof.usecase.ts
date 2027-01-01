import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, InvalidValueError, NotFoundError } from '../../../common/domain-error';
import type { AuctionId } from '../../../common/ids';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import { SPONSORSHIP_PROOF_STATUS } from '../../../common/sponsorship-proof-status';
import type { ReviewProofInput } from './review-proof-input';
import { ReviewProofNotifier } from './review-proof-notifier';
import { ReviewProofUsecaseDb } from './review-proof.usecase.db';

@Injectable()
export class ReviewProofUsecase {
  private readonly logger = new Logger(ReviewProofUsecase.name);

  constructor(
    private readonly db: ReviewProofUsecaseDb,
    private readonly notifier: ReviewProofNotifier,
  ) {}

  async execute(input: ReviewProofInput): Promise<void> {
    const reason = input.reason?.trim() ?? '';

    if (input.decision === 'REJECT' && reason === '') {
      throw new InvalidValueError('rejection_reason_required');
    }

    const reviewedAt = new Date();
    const applied = await this.apply(input, reason, reviewedAt);

    if (!applied) {
      await this.throwForMiss(input.auctionId, input.reviewedMediaKey);
    }

    await this.notifier.notify({ auctionId: input.auctionId, decision: input.decision, reason, reviewedAt });
  }

  private async apply(input: ReviewProofInput, reason: string, reviewedAt: Date): Promise<boolean> {
    const decision = {
      auctionId: input.auctionId,
      reviewedMediaKey: input.reviewedMediaKey,
      reviewerId: input.reviewerId,
      at: reviewedAt,
    };

    if (input.decision === 'APPROVE') {
      return this.db.approve(decision);
    }

    const updated = await this.db.reject({ ...decision, reason });

    return updated === 1;
  }

  private async throwForMiss(auctionId: AuctionId, reviewedMediaKey: SponsorshipProofKey): Promise<never> {
    const state = await this.db.findState(auctionId);

    if (!state || state.proof == null) {
      this.logger.warn(`No proof found for auction ${auctionId} on review`);

      throw new NotFoundError('proof_not_found');
    }

    if (state.proof.status !== SPONSORSHIP_PROOF_STATUS.PENDING) {
      this.logger.warn(`Proof of auction ${auctionId} is ${state.proof.status}, not pending`);

      throw new ConflictError('proof_not_pending');
    }

    if (state.outcome !== 'AWAITING_PROOF') {
      this.logger.warn(`Auction ${auctionId} is ${state.outcome}, not awaiting proof`);

      throw new ConflictError('proof_not_awaiting');
    }

    if (state.proof.mediaKey !== reviewedMediaKey) {
      this.logger.warn(`Proof media of auction ${auctionId} changed since it was reviewed`);

      throw new ConflictError('proof_media_changed');
    }

    this.logger.warn(`Review of auction ${auctionId} lost a race with a concurrent change`);

    throw new ConflictError('proof_review_conflict');
  }
}
