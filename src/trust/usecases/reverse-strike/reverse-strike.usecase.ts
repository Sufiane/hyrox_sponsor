import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import type { ReverseStrikeInput } from './reverse-strike-input';
import { ReverseStrikeUsecaseDb } from './reverse-strike.usecase.db';

@Injectable()
export class ReverseStrikeUsecase {
  private readonly logger = new Logger(ReverseStrikeUsecase.name);

  constructor(private readonly db: ReverseStrikeUsecaseDb) {}

  async execute(input: ReverseStrikeInput): Promise<void> {
    const outcome = await this.db.reverse({ strikeId: input.strikeId, staffId: input.staffId, at: new Date() });

    if (outcome.status === 'not_found') {
      this.logger.warn(`Strike ${input.strikeId} not found`);

      throw new NotFoundError('strike_not_found');
    }

    if (outcome.status === 'already_reversed') {
      this.logger.warn(`Strike ${input.strikeId} is already reversed`);

      throw new ConflictError('strike_already_reversed');
    }

    if (outcome.unbanned) {
      this.logger.log(`Strike ${input.strikeId} reversed by ${input.staffId} lifted a strike-limit ban`);
    }
  }
}
