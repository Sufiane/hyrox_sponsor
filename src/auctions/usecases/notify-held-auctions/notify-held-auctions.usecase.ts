import { Injectable, Logger } from '@nestjs/common';
import type { RaceEntryId } from '../../../common/ids';
import { processInBatches } from '../../process-in-batches';
import { HeldAuctionsNotifier, type HeldTarget } from './held-auctions-notifier';
import { NotifyHeldAuctionsUsecaseDb } from './notify-held-auctions.usecase.db';

@Injectable()
export class NotifyHeldAuctionsUsecase {
  private readonly logger = new Logger(NotifyHeldAuctionsUsecase.name);

  constructor(
    private readonly db: NotifyHeldAuctionsUsecaseDb,
    private readonly notifier: HeldAuctionsNotifier,
  ) {}

  async execute(now: Date): Promise<number> {
    let notified = 0;

    await processInBatches<HeldTarget, RaceEntryId>(
      (after, limit) => this.db.findHeld(now, after, limit),
      (target) => target.raceEntryId,
      async (page) => {
        for (const target of page) {
          notified += await this.notifyOne(target, now);
        }
      },
    );

    return notified;
  }

  private async notifyOne(target: HeldTarget, now: Date): Promise<number> {
    try {
      const claimed = await this.db.claim(target.raceEntryId, now);

      if (!claimed) {
        return 0;
      }

      const sent = await this.notifier.notifyHeld(target);

      return sent ? 1 : 0;
    } catch (error) {
      this.logger.error(
        `Race entry ${target.raceEntryId} hold notification deferred: ${error instanceof Error ? error.message : String(error)}`,
      );

      return 0;
    }
  }
}
