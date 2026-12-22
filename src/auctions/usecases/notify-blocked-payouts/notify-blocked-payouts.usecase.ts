import { Injectable, Logger } from '@nestjs/common';
import type { RaceEntryId } from '../../../common/ids';
import { processInBatches } from '../../process-in-batches';
import { BlockedPayoutsNotifier, type BlockedTarget } from './blocked-payouts-notifier';
import { NotifyBlockedPayoutsUsecaseDb } from './notify-blocked-payouts.usecase.db';
import { dueSlot, earliest } from './payout-reminder-schedule';

const ONE_DAY_MILLIS = 86_400_000;

@Injectable()
export class NotifyBlockedPayoutsUsecase {
  private readonly logger = new Logger(NotifyBlockedPayoutsUsecase.name);

  constructor(
    private readonly db: NotifyBlockedPayoutsUsecaseDb,
    private readonly notifier: BlockedPayoutsNotifier,
  ) {}

  async execute(now: Date): Promise<number> {
    let sent = 0;

    await processInBatches<BlockedTarget, RaceEntryId>(
      (after, limit) => this.db.findDue(now, after, limit),
      (target) => target.raceEntryId,
      async (page) => {
        for (const target of page) {
          sent += await this.notifyOne(target, now);
        }
      },
    );

    return sent;
  }

  private async notifyOne(target: BlockedTarget, now: Date): Promise<number> {
    try {
      const anchor = earliest(target.approvedAt);

      if (anchor === null) {
        return 0;
      }

      const slot = dueSlot(anchor, now, target.sent);

      if (slot === null) {
        return 0;
      }

      const claimed = await this.db.claim(target.raceEntryId, target.sent, slot);

      if (!claimed) {
        return 0;
      }

      const daysWaiting = Math.floor((now.getTime() - anchor.getTime()) / ONE_DAY_MILLIS);
      const delivered = await this.notifier.notifyBlocked(target, slot, daysWaiting);

      return delivered ? 1 : 0;
    } catch (error) {
      this.logger.error(
        `Race entry ${target.raceEntryId} payout reminder deferred: ${error instanceof Error ? error.message : String(error)}`,
      );

      return 0;
    }
  }
}
