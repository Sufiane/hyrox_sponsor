import type { RecordStrikeResult } from './strike-recorder.db';

export type NewBan = { bannedAt: Date; activeCount: number };

export function toNewBan(strike: RecordStrikeResult): NewBan | null {
  if (!strike.newlyBanned || strike.bannedAt === null) {
    return null;
  }

  return { bannedAt: strike.bannedAt, activeCount: strike.activeCount };
}
