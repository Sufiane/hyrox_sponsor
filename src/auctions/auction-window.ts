import type { IanaTimezone } from '../common/iana-timezone';
import { instantAtLocalMidnight } from '../common/zoned-time';

export const OPEN_DAYS_BEFORE_RACE = 12;
export const CLOSE_DAYS_BEFORE_RACE = 5;
export const PROOF_WINDOW_HOURS = 48;
export const PROOF_REJECTION_GRACE_HOURS = 24;
export const PAYMENT_ACTION_WINDOW_HOURS = 24;
export const EARLIER_CHARGE_WAIT_HOURS = 72;
export const PRE_OPEN_NUDGE_LEAD_DAYS = 2;

const MILLIS_PER_HOUR = 3_600_000;
export const MILLIS_PER_DAY = 86_400_000;

export const PRE_OPEN_NUDGE_LEAD_MILLIS = PRE_OPEN_NUDGE_LEAD_DAYS * MILLIS_PER_DAY;

export type AuctionWindow = { openAt: Date; closeAt: Date };

function daysBefore(localDate: Date, days: number): Date {
  return new Date(localDate.getTime() - days * MILLIS_PER_DAY);
}

export function auctionWindow(raceLocalDate: Date, timezone: IanaTimezone): AuctionWindow {
  return {
    openAt: instantAtLocalMidnight(daysBefore(raceLocalDate, OPEN_DAYS_BEFORE_RACE), timezone),
    closeAt: instantAtLocalMidnight(daysBefore(raceLocalDate, CLOSE_DAYS_BEFORE_RACE), timezone),
  };
}

export function proofDeadline(raceDate: Date): Date {
  return new Date(raceDate.getTime() + PROOF_WINDOW_HOURS * MILLIS_PER_HOUR);
}

export function paymentActionDeadline(now: Date, raceDate: Date): Date {
  const windowEnd = new Date(now.getTime() + PAYMENT_ACTION_WINDOW_HOURS * MILLIS_PER_HOUR);

  return windowEnd.getTime() < raceDate.getTime() ? windowEnd : raceDate;
}

export function earlierChargeWaitDeadline(createdAt: Date, raceDate: Date): Date {
  const windowEnd = new Date(createdAt.getTime() + EARLIER_CHARGE_WAIT_HOURS * MILLIS_PER_HOUR);

  return windowEnd.getTime() < raceDate.getTime() ? windowEnd : raceDate;
}

export function proofDeadlineAfterRejection(currentDeadlineAt: Date, reviewedAt: Date): Date {
  const extended = new Date(reviewedAt.getTime() + PROOF_REJECTION_GRACE_HOURS * MILLIS_PER_HOUR);

  return extended.getTime() > currentDeadlineAt.getTime() ? extended : currentDeadlineAt;
}
