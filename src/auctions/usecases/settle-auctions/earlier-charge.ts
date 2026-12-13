import type { Cents } from '../../../common/money';
import type { IntentSnapshot, IntentStatus } from '../../../stripe/stripe-gateway';

const RANK: Record<IntentStatus, number> = {
  succeeded: 0,
  processing: 1,
  requires_action: 2,
  requires_capture: 3,
  other: 4,
  requires_payment_method: 5,
  canceled: 6,
};

export function isAdoptableIgnoringDispute(intent: IntentSnapshot, amountCents: Cents): boolean {
  return intent.status === 'succeeded' && intent.amountCents === amountCents && intent.refundedCents === 0;
}

export function isAdoptable(intent: IntentSnapshot, amountCents: Cents): boolean {
  return isAdoptableIgnoringDispute(intent, amountCents) && !intent.disputed;
}

export function pickEarlierCharge(intents: readonly IntentSnapshot[], amountCents: Cents): IntentSnapshot | null {
  const ordered = [...intents].sort(
    (left, right) =>
      RANK[left.status] - RANK[right.status] ||
      Number(isAdoptable(right, amountCents)) - Number(isAdoptable(left, amountCents)),
  );

  return ordered[0] ?? null;
}

export type EarlierChargeClass = 'none' | 'adopt' | 'authenticate' | 'fail' | 'processing' | 'needs_staff';

export function classifyEarlierCharge(earlier: IntentSnapshot | null, amountCents: Cents): EarlierChargeClass {
  if (earlier === null) {
    return 'none';
  }

  if (isAdoptable(earlier, amountCents)) {
    return 'adopt';
  }

  if (earlier.status === 'requires_action') {
    return 'authenticate';
  }

  if (earlier.status === 'requires_payment_method' || earlier.status === 'canceled') {
    return 'fail';
  }

  return earlier.status === 'processing' ? 'processing' : 'needs_staff';
}
