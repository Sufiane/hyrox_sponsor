import { Injectable, Logger } from '@nestjs/common';
import { RefreshTokenDb } from '../auth/refresh-token.db';
import { StaffRefreshTokenDb } from '../staff-auth/staff-refresh-token.db';

const GRACE_DAYS = 30;
const BATCH_SIZE = 1_000;
const MAX_BATCHES_PER_TABLE = 50;
const MILLIS_PER_DAY = 86_400_000;

export interface TokenPurgeTotals {
  athleteDeleted: number;
  staffDeleted: number;
}

type DeleteBatch = (cutoff: Date, limit: number) => Promise<number>;

@Injectable()
export class TokenPurgeService {
  private readonly logger = new Logger(TokenPurgeService.name);

  constructor(
    private readonly athleteDb: RefreshTokenDb,
    private readonly staffDb: StaffRefreshTokenDb,
  ) {}

  async execute(now: Date): Promise<TokenPurgeTotals> {
    const cutoff = new Date(now.getTime() - GRACE_DAYS * MILLIS_PER_DAY);
    const athleteDeleted = await this.drain(
      'refresh_tokens',
      (before, limit) => this.athleteDb.deleteExpiredBatch(before, limit),
      cutoff,
    );
    const staffDeleted = await this.drain(
      'staff_refresh_tokens',
      (before, limit) => this.staffDb.deleteExpiredBatch(before, limit),
      cutoff,
    );

    if (athleteDeleted > 0 || staffDeleted > 0) {
      this.logger.log(`refresh_token_purge athlete_deleted=${athleteDeleted} staff_deleted=${staffDeleted}`);
    }

    return { athleteDeleted, staffDeleted };
  }

  private async drain(table: string, deleteBatch: DeleteBatch, cutoff: Date): Promise<number> {
    let deleted = 0;

    try {
      for (let batch = 0; batch < MAX_BATCHES_PER_TABLE; batch++) {
        const count = await deleteBatch(cutoff, BATCH_SIZE);

        deleted += count;

        if (count < BATCH_SIZE) {
          break;
        }
      }
    } catch (error) {
      this.logger.warn(
        `refresh_token_purge_failed table=${table} ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return deleted;
  }
}
