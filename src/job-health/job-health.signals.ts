import type { AuctionId } from '../common/ids';

export const SIGNAL_CODES = [
  'auction_close_overdue',
  'settlement_stuck',
  'settlement_attempts_high',
  'payment_failed_recent',
  'payout_stuck',
  'payout_attempts_high',
  'expiry_attempts_high',
  'expiry_overdue',
  'refund_blocked_pending_proof',
  'auction_held_payout_gate',
] as const;

export type SignalCode = (typeof SIGNAL_CODES)[number];
export type Severity = 'error' | 'warn';
export type ProbeSample = { auctionId: AuctionId; since: Date };
export type Probe = { count: number; sample: readonly ProbeSample[] };
export type Finding = {
  code: SignalCode;
  severity: Severity;
  count: number;
  oldestAgeMinutes: number;
  auctionIds: readonly AuctionId[];
};

const MINUTE_MILLIS = 60_000;
const HOUR_MILLIS = 3_600_000;

export const SAMPLE_SIZE = 5;

export const THRESHOLDS = {
  closeOverdueMillis: 15 * MINUTE_MILLIS,
  settlementStuckMillis: HOUR_MILLIS,
  paymentFailedWindowMillis: 24 * HOUR_MILLIS,
  payoutStuckMillis: 24 * HOUR_MILLIS,
  expiryOverdueMillis: HOUR_MILLIS,
  heldByPayoutGateMillis: 24 * HOUR_MILLIS,
  attempts: 3,
} as const;

const SEVERITY: Record<SignalCode, Severity> = {
  auction_close_overdue: 'error',
  settlement_stuck: 'error',
  settlement_attempts_high: 'error',
  payment_failed_recent: 'warn',
  payout_stuck: 'error',
  payout_attempts_high: 'error',
  expiry_attempts_high: 'error',
  expiry_overdue: 'error',
  refund_blocked_pending_proof: 'warn',
  auction_held_payout_gate: 'warn',
};

export function evaluateSignals(probes: Record<SignalCode, Probe>, now: Date): Finding[] {
  const findings: Finding[] = [];

  for (const code of SIGNAL_CODES) {
    const probe = probes[code];

    if (probe.count === 0) {
      continue;
    }

    const oldest = probe.sample[0];
    const ageMillis = oldest === undefined ? 0 : now.getTime() - oldest.since.getTime();

    findings.push({
      code,
      severity: SEVERITY[code],
      count: probe.count,
      oldestAgeMinutes: Math.max(0, Math.floor(ageMillis / MINUTE_MILLIS)),
      auctionIds: probe.sample.map((sample) => sample.auctionId),
    });
  }

  return findings;
}
