import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuctionId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier, type OutboundMessage } from '../../../notifications/notifier';
import { proofApprovedMessages, proofRejectedMessage } from './review-proof-messages';
import { ReviewProofUsecaseDb } from './review-proof.usecase.db';

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class ReviewProofNotifier {
  private readonly logger = new Logger(ReviewProofNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly db: ReviewProofUsecaseDb,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notify(input: {
    auctionId: AuctionId;
    decision: 'APPROVE' | 'REJECT';
    reason: string;
    reviewedAt: Date;
  }): Promise<void> {
    try {
      const target = await this.db.findNotifyContext(input.auctionId);

      if (target === null) {
        this.logger.warn(`Auction ${input.auctionId} review notification skipped: no context`);

        return;
      }

      const context = {
        ...target,
        auctionId: input.auctionId,
        webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }),
      };

      if (input.decision === 'APPROVE') {
        for (const message of proofApprovedMessages(context)) {
          await this.send(message, input.auctionId);
        }

        return;
      }

      await this.send(proofRejectedMessage({ ...context, reason: input.reason }, input.reviewedAt), input.auctionId);
    } catch (error) {
      this.logger.warn(`Auction ${input.auctionId} review notification skipped: ${errorClass(error)}`);
    }
  }

  private async send(message: OutboundMessage, auctionId: AuctionId): Promise<void> {
    try {
      await this.notifier.send(message);
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} ${message.kind} notification skipped: ${errorClass(error)}`);
    }
  }
}
