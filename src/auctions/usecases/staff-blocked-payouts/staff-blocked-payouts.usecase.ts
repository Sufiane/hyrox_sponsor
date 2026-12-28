import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import type { NormalizedEmail } from '../../../common/email';
import type { AthleteId, RaceEntryId, StaffId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import { connectStatus, type ConnectStatus } from '../../../connect/connect-status';
import { BlockedPayoutsNotifier, type BlockedTarget } from '../notify-blocked-payouts/blocked-payouts-notifier';
import {
  earliest,
  PAYOUT_REMINDER_SCHEDULE_MILLIS,
  wholeDaysBetween,
} from '../notify-blocked-payouts/payout-reminder-schedule';
import { StaffBlockedPayoutsUsecaseDb, type StaffBlockedRow } from './staff-blocked-payouts.usecase.db';

export const STAFF_NUDGE_COOLDOWN_MILLIS = 86_400_000;
export const BLOCKED_LIST_LIMIT = 100;

export type BlockedPayoutItem = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athlete: { id: AthleteId; name: string; email: NormalizedEmail };
  connectStatus: ConnectStatus;
  emailVerified: boolean;
  isBanned: boolean;
  waitingCount: number;
  oldestApprovedAt: Date;
  daysWaiting: number;
  amountAtRiskCents: Cents;
  remindersSent: number;
  remindersExhausted: boolean;
  lastStaffNudgeAt: Date | null;
  lastStaffNudgeBy: StaffId | null;
  canNudge: boolean;
};

export type BlockedPayoutList = { items: BlockedPayoutItem[]; total: number };

@Injectable()
export class StaffBlockedPayoutsUsecase {
  private readonly logger = new Logger(StaffBlockedPayoutsUsecase.name);

  constructor(
    private readonly db: StaffBlockedPayoutsUsecaseDb,
    private readonly notifier: BlockedPayoutsNotifier,
  ) {}

  async list(now: Date): Promise<BlockedPayoutList> {
    const rows = await this.db.listBlocked();
    const items: BlockedPayoutItem[] = [];

    for (const row of rows) {
      const oldest = earliest(row.approvedAt);

      if (oldest !== null) {
        items.push(this.toItem(row, oldest, now));
      }
    }

    items.sort((left, right) => left.oldestApprovedAt.getTime() - right.oldestApprovedAt.getTime());

    return { items: items.slice(0, BLOCKED_LIST_LIMIT), total: items.length };
  }

  async nudge(id: RaceEntryId, staffId: StaffId, now: Date): Promise<void> {
    const row = await this.db.findBlocked(id);
    const oldest = row === null ? null : earliest(row.approvedAt);

    if (row === null || oldest === null) {
      this.logger.warn(`Staff ${staffId} nudged race entry ${id} which has no blocked payout`);

      throw new NotFoundError('blocked_payout_not_found');
    }

    this.assertNudgeable(row, staffId, now);

    const claimed = await this.db.claimNudge(id, row.lastNudgedAt, now, staffId);

    if (!claimed) {
      this.logger.warn(`Staff ${staffId} lost the nudge claim for race entry ${id}`);

      throw new ConflictError('nudge_too_soon');
    }

    const delivered = await this.notifier.notifyStaffNudge(this.toTarget(row), wholeDaysBetween(oldest, now), now);

    if (!delivered) {
      await this.db.revertNudge(id, now, { at: row.lastNudgedAt, by: row.lastNudgedBy });
      this.logger.warn(`Staff nudge for race entry ${id} by ${staffId} was not delivered, claim reverted`);

      throw new ConflictError('nudge_delivery_failed');
    }

    this.logger.warn(`payout_staff_action action=nudge race_entry=${id} staff=${staffId}`);
  }

  private assertNudgeable(row: StaffBlockedRow, staffId: StaffId, now: Date): void {
    if (row.athlete.isBanned) {
      this.logger.warn(`Staff ${staffId} nudged race entry ${row.raceEntryId} whose athlete is banned`);

      throw new ConflictError('athlete_banned');
    }

    if (!row.athlete.emailVerified) {
      this.logger.warn(`Staff ${staffId} nudged race entry ${row.raceEntryId} whose athlete email is unverified`);

      throw new ConflictError('athlete_email_unverified');
    }

    if (row.lastNudgedAt !== null && now.getTime() - row.lastNudgedAt.getTime() < STAFF_NUDGE_COOLDOWN_MILLIS) {
      this.logger.warn(`Staff ${staffId} nudged race entry ${row.raceEntryId} inside the cooldown`);

      throw new ConflictError('nudge_too_soon');
    }
  }

  private toTarget(row: StaffBlockedRow): BlockedTarget {
    return {
      raceEntryId: row.raceEntryId,
      raceName: row.raceName,
      athlete: { name: row.athlete.name, email: row.athlete.email },
      sent: row.remindersSent,
      approvedAt: row.approvedAt,
      waitingCount: row.approvedAt.length,
    };
  }

  private toItem(row: StaffBlockedRow, oldest: Date, now: Date): BlockedPayoutItem {
    return {
      raceEntryId: row.raceEntryId,
      raceName: row.raceName,
      athlete: { id: row.athlete.id, name: row.athlete.name, email: row.athlete.email },
      connectStatus: connectStatus(row.athlete),
      emailVerified: row.athlete.emailVerified,
      isBanned: row.athlete.isBanned,
      waitingCount: row.approvedAt.length,
      oldestApprovedAt: oldest,
      daysWaiting: wholeDaysBetween(oldest, now),
      amountAtRiskCents: row.amountAtRiskCents,
      remindersSent: row.remindersSent,
      remindersExhausted: row.remindersSent >= PAYOUT_REMINDER_SCHEDULE_MILLIS.length,
      lastStaffNudgeAt: row.lastNudgedAt,
      lastStaffNudgeBy: row.lastNudgedBy,
      canNudge: row.athlete.emailVerified && !row.athlete.isBanned,
    };
  }
}
