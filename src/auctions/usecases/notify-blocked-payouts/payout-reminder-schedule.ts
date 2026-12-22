export const PAYOUT_REMINDER_SCHEDULE_MILLIS = [86_400_000, 604_800_000, 2_592_000_000] as const;

const ONE_DAY_MILLIS = 86_400_000;

export function wholeDaysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / ONE_DAY_MILLIS);
}

export function elapsedSlots(anchor: Date, now: Date): number {
  const waited = now.getTime() - anchor.getTime();
  let slots = 0;

  for (const offset of PAYOUT_REMINDER_SCHEDULE_MILLIS) {
    if (offset <= waited) {
      slots += 1;
    }
  }

  return slots;
}

export function dueSlot(anchor: Date, now: Date, sent: number): number | null {
  const slots = elapsedSlots(anchor, now);

  if (slots > sent) {
    return slots;
  }

  return null;
}

export function earliest(dates: readonly Date[]): Date | null {
  let oldest: Date | null = null;

  for (const date of dates) {
    if (oldest === null || date.getTime() < oldest.getTime()) {
      oldest = date;
    }
  }

  return oldest;
}
