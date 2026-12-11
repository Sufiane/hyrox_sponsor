import type { HoldRelease } from '../../../escrow/escrow-transaction.db';
import type { IntentSnapshot } from '../../../stripe/stripe-gateway';
import type { BidFacts, IntentLedger } from './reconcile-payments.usecase.db';

export type FlagCode =
  'stray_charge' | 'duplicate_charge' | 'processing_stray' | 'unknown_hold' | 'unknown_charge' | 'ledger_mismatch';

export type ReconciliationAction =
  | { kind: 'none' }
  | { kind: 'cancel_orphan' }
  | { kind: 'release_hold'; release: HoldRelease }
  | { kind: 'record_voided'; release: HoldRelease }
  | { kind: 'flag'; code: FlagCode };

export type ReconciliationFacts = {
  intent: IntentSnapshot;
  ledger: IntentLedger | null;
  bid: BidFacts | null;
  originKnown: boolean;
};

const NONE: ReconciliationAction = { kind: 'none' };
const SUPERSEDED: ReadonlySet<string> = new Set(['OUTBID', 'LOST', 'PAYMENT_FAILED', 'WITHDRAWN']);
const COLLECTING: ReadonlySet<string> = new Set(['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED']);

function flag(code: FlagCode): ReconciliationAction {
  return { kind: 'flag', code };
}

function isOpenHold(ledger: IntentLedger): boolean {
  return ledger.types.includes('AUTHORIZED') && !ledger.types.includes('VOIDED') && !ledger.types.includes('CAPTURED');
}

function releaseOf(intent: IntentSnapshot, ledger: IntentLedger): HoldRelease {
  return { bidId: ledger.bidId, paymentIntentId: intent.id, amountCents: ledger.authorizedCents };
}

function onUncaptured({ intent, ledger, originKnown }: ReconciliationFacts): ReconciliationAction {
  if (ledger === null) {
    if (intent.origin.kind !== 'bid_hold') {
      return NONE;
    }

    return originKnown ? { kind: 'cancel_orphan' } : flag('unknown_hold');
  }

  if (!isOpenHold(ledger)) {
    return flag('ledger_mismatch');
  }

  const paidElsewhere = ledger.capturedIntentId !== null && ledger.capturedIntentId !== intent.id;

  if (SUPERSEDED.has(ledger.bidStatus) || paidElsewhere) {
    return { kind: 'release_hold', release: releaseOf(intent, ledger) };
  }

  return NONE;
}

function onCanceled({ intent, ledger }: ReconciliationFacts): ReconciliationAction {
  if (ledger === null || !isOpenHold(ledger)) {
    return NONE;
  }

  return { kind: 'record_voided', release: releaseOf(intent, ledger) };
}

function onUnknownBid({ intent, originKnown }: ReconciliationFacts): ReconciliationAction {
  if (intent.origin.kind === 'close_charge') {
    return flag('unknown_charge');
  }

  if (intent.origin.kind === 'bid_hold' && originKnown) {
    return flag(intent.status === 'processing' ? 'processing_stray' : 'stray_charge');
  }

  return NONE;
}

function onMoneyMoving(facts: ReconciliationFacts): ReconciliationAction {
  const { intent } = facts;
  const bid = facts.ledger ?? facts.bid;

  if (intent.status === 'succeeded' && intent.refundedCents >= intent.amountCents) {
    return NONE;
  }

  if (bid === null) {
    return onUnknownBid(facts);
  }

  if (bid.capturedIntentId === intent.id) {
    return NONE;
  }

  if (intent.status === 'succeeded' && bid.capturedIntentId !== null) {
    return flag('duplicate_charge');
  }

  if (bid.bidStatus === 'WON' && COLLECTING.has(bid.auctionOutcome)) {
    return NONE;
  }

  return flag(intent.status === 'processing' ? 'processing_stray' : 'stray_charge');
}

export function decideReconciliation(facts: ReconciliationFacts): ReconciliationAction {
  const { status } = facts.intent;

  if (status === 'requires_capture') {
    return onUncaptured(facts);
  }

  if (status === 'canceled') {
    return onCanceled(facts);
  }

  if (status === 'succeeded' || status === 'processing') {
    return onMoneyMoving(facts);
  }

  return NONE;
}
