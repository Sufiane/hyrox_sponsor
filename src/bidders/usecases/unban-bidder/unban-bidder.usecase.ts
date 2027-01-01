import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import type { UnbanBidderInput } from './unban-bidder-input';
import { UnbanBidderUsecaseDb } from './unban-bidder.usecase.db';

@Injectable()
export class UnbanBidderUsecase {
  private readonly logger = new Logger(UnbanBidderUsecase.name);

  constructor(private readonly db: UnbanBidderUsecaseDb) {}

  async execute(input: UnbanBidderInput): Promise<void> {
    const outcome = await this.db.unban({ bidderId: input.bidderId, at: new Date() });

    if (outcome.status === 'not_found') {
      this.logger.warn(`Bidder ${input.bidderId} not found when unbanning`);

      throw new NotFoundError('bidder_not_found');
    }

    if (outcome.status === 'not_banned') {
      this.logger.warn(`Bidder ${input.bidderId} has no active ban to lift`);

      throw new ConflictError('bidder_not_banned');
    }

    this.logger.log(`Bidder ${input.bidderId} unbanned by ${input.staffId}`);
  }
}
