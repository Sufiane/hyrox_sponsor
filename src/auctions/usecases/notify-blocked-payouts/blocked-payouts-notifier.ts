import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { payoutSetupReminderMessage } from './blocked-payouts-messages';

export type BlockedTarget = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athlete: { name: string; email: NormalizedEmail };
  sent: number;
  approvedAt: readonly Date[];
  waitingCount: number;
};

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class BlockedPayoutsNotifier {
  private readonly logger = new Logger(BlockedPayoutsNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notifyBlocked(target: BlockedTarget, slot: number, daysWaiting: number): Promise<boolean> {
    try {
      await this.notifier.send(
        payoutSetupReminderMessage({
          raceEntryId: target.raceEntryId,
          raceName: target.raceName,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }),
          waitingCount: target.waitingCount,
          daysWaiting,
          slot,
        }),
      );

      return true;
    } catch (error) {
      this.logger.warn(`Race entry ${target.raceEntryId} payout reminder skipped: ${errorClass(error)}`);

      return false;
    }
  }
}
