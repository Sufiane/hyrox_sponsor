import { Injectable, Logger } from '@nestjs/common';
import type { RaceEntryId } from '../../../common/ids';
import { processInBatches } from '../../process-in-batches';
import { NotifyPreOpenPayoutsUsecaseDb } from './notify-pre-open-payouts.usecase.db';
import { PreOpenPayoutsNotifier, type PreOpenTarget } from './pre-open-payouts-notifier';

@Injectable()
export class NotifyPreOpenPayoutsUsecase {
  private readonly logger = new Logger(NotifyPreOpenPayoutsUsecase.name);

  constructor(
    private readonly db: NotifyPreOpenPayoutsUsecaseDb,
    private readonly notifier: PreOpenPayoutsNotifier,
  ) {}

  async execute(now: Date): Promise<number> {
    let notified = 0;

    try {
      await processInBatches<PreOpenTarget, RaceEntryId>(
        (after, limit) => this.db.findDue(now, after, limit),
        (target) => target.raceEntryId,
        async (page) => {
          for (const target of page) {
            notified += await this.notifyOne(target, now);
          }
        },
      );
    } catch (error) {
      this.logger.error(
        `Pre-open nudge sweep stopped early: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return notified;
  }

  private async notifyOne(target: PreOpenTarget, now: Date): Promise<number> {
    try {
      const claimed = await this.db.claim(target.raceEntryId, now);

      if (!claimed) {
        return 0;
      }

      const sent = await this.notifier.notifyPreOpen(target, now);

      return sent ? 1 : 0;
    } catch (error) {
      this.logger.error(
        `Race entry ${target.raceEntryId} pre-open nudge deferred: ${error instanceof Error ? error.message : String(error)}`,
      );

      return 0;
    }
  }
}
