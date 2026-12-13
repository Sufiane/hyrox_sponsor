export const STRIKE_BAN_THRESHOLD = 3;
export const BAN_REASON_STRIKE_LIMIT = 'strike_limit';

export function shouldBan(activeCount: number): boolean {
  return activeCount >= STRIKE_BAN_THRESHOLD;
}
