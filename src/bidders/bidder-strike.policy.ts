export const DAY_MS = 86_400_000;

export const BAN_REASON_STRIKE_LIMIT = 'strike_limit';
export const BAN_REASON_MANUAL = 'manual';

export type BanPolicy = {
  tempBanThreshold: number;
  permanentBanThreshold: number;
  tempBanDays: number;
  expiryDays: number;
};
export type BanState = { bannedAt: Date | null; banExpiresAt: Date | null };
export type BanDecision = { kind: 'none' } | { kind: 'temporary'; expiresAt: Date } | { kind: 'permanent' };

export function isPermanentBan(state: BanState): boolean {
  return state.bannedAt !== null && state.banExpiresAt === null;
}

export function isBidderBanned(state: BanState, now: Date): boolean {
  if (state.bannedAt === null) {
    return false;
  }

  return state.banExpiresAt === null || state.banExpiresAt > now;
}

export function strikeCutoff(now: Date, policy: Pick<BanPolicy, 'expiryDays'>): Date {
  return new Date(now.getTime() - policy.expiryDays * DAY_MS);
}

export function decideBan(activeCount: number, state: BanState, now: Date, policy: BanPolicy): BanDecision {
  if (activeCount >= policy.permanentBanThreshold && !isPermanentBan(state)) {
    return { kind: 'permanent' };
  }

  if (activeCount >= policy.tempBanThreshold && !isBidderBanned(state, now)) {
    return { kind: 'temporary', expiresAt: new Date(now.getTime() + policy.tempBanDays * DAY_MS) };
  }

  return { kind: 'none' };
}
