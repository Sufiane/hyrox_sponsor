import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import type { ReverseBidderStrikeInput } from './reverse-bidder-strike-input';
import { ReverseBidderStrikeUsecaseDb } from './reverse-bidder-strike.usecase.db';

@Injectable()
export class ReverseBidderStrikeUsecase {
  private readonly logger = new Logger(ReverseBidderStrikeUsecase.name);

  constructor(private readonly db: ReverseBidderStrikeUsecaseDb) {}

  async execute(input: ReverseBidderStrikeInput): Promise<void> {
    const outcome = await this.db.reverse({ strikeId: input.strikeId, staffId: input.staffId, at: new Date() });

    if (outcome.status === 'not_found') {
      this.logger.warn(`Bidder strike ${input.strikeId} not found`);

      throw new NotFoundError('bidder_strike_not_found');
    }

    if (outcome.status === 'already_reversed') {
      this.logger.warn(`Bidder strike ${input.strikeId} is already reversed`);

      throw new ConflictError('bidder_strike_already_reversed');
    }

    if (outcome.unbanned) {
      this.logger.log(`Bidder strike ${input.strikeId} reversed by ${input.staffId} lifted a strike-limit ban`);
    }
  }
}
