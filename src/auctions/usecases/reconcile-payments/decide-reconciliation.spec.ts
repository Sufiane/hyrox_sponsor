import { auctionId, bidderId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { IntentOrigin, IntentSnapshot, IntentStatus } from '../../../stripe/stripe-gateway';
import { decideReconciliation, type ReconciliationFacts } from './decide-reconciliation';
import type { IntentLedger } from './reconcile-payments.usecase.db';

const id = stripePaymentIntentId('pi_1');
const other = stripePaymentIntentId('pi_2');
const hold: IntentOrigin = { kind: 'bid_hold', auctionId: auctionId('a'), bidderId: bidderId('b') };
const charge: IntentOrigin = {
  kind: 'close_charge',
  auctionId: auctionId('a'),
  bidId: bidId('bid-1'),
  bidderId: bidderId('b'),
};
const release = { bidId: bidId('bid-1'), paymentIntentId: id, amountCents: cents(5_000) };

function intent(status: IntentStatus, origin: IntentOrigin = hold, refunded = 0): IntentSnapshot {
  return {
    id,
    status,
    amountCents: cents(5_000),
    refundedCents: cents(refunded),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    origin,
  };
}

function ledger(overrides: Partial<IntentLedger> = {}): IntentLedger {
  return {
    bidId: bidId('bid-1'),
    bidStatus: 'OUTBID',
    auctionOutcome: 'OTHER',
    capturedIntentId: null,
    types: ['AUTHORIZED'],
    authorizedCents: cents(5_000),
    ...overrides,
  };
}

function facts(overrides: Partial<ReconciliationFacts>): ReconciliationFacts {
  return { intent: intent('requires_capture'), ledger: null, bid: null, originKnown: true, ...overrides };
}

describe('decideReconciliation', () => {
  describe('when a hold has no row and belongs here', () => {
    it('cancels the orphan', () => {
      expect(decideReconciliation(facts({}))).toEqual({ kind: 'cancel_orphan' });
    });
  });

  describe('when a hold has no row and is not ours', () => {
    it('flags it', () => {
      expect(decideReconciliation(facts({ originKnown: false }))).toEqual({ kind: 'flag', code: 'unknown_hold' });
    });
  });

  describe('when an uncaptured intent has no known origin', () => {
    it('does nothing', () => {
      const result = decideReconciliation(facts({ intent: intent('requires_capture', { kind: 'unknown' }) }));

      expect(result).toEqual({ kind: 'none' });
    });
  });

  describe.each([['OUTBID'], ['LOST'], ['PAYMENT_FAILED'], ['WITHDRAWN']] as const)(
    'when the held bid is %s',
    (bidStatus) => {
      it('releases the hold', () => {
        const result = decideReconciliation(facts({ ledger: ledger({ bidStatus }) }));

        expect(result).toEqual({ kind: 'release_hold', release });
      });
    },
  );

  describe('when the held bid was paid on another intent', () => {
    it('releases the hold', () => {
      const result = decideReconciliation(facts({ ledger: ledger({ bidStatus: 'WON', capturedIntentId: other }) }));

      expect(result).toEqual({ kind: 'release_hold', release });
    });
  });

  describe.each([['LEADING'], ['WON']] as const)('when the held bid is %s and unpaid', (bidStatus) => {
    it('keeps the hold', () => {
      expect(decideReconciliation(facts({ ledger: ledger({ bidStatus }) }))).toEqual({ kind: 'none' });
    });
  });

  describe('when the ledger says voided but stripe still holds', () => {
    it('flags the mismatch', () => {
      const result = decideReconciliation(facts({ ledger: ledger({ types: ['AUTHORIZED', 'VOIDED'] }) }));

      expect(result).toEqual({ kind: 'flag', code: 'ledger_mismatch' });
    });
  });

  describe('when stripe canceled an open hold', () => {
    it('records it voided', () => {
      const result = decideReconciliation(facts({ intent: intent('canceled'), ledger: ledger() }));

      expect(result).toEqual({ kind: 'record_voided', release });
    });
  });

  describe('when a charge succeeded', () => {
    const succeeded = intent('succeeded', charge);

    describe('when it was refunded in full', () => {
      it('does nothing', () => {
        const result = decideReconciliation(facts({ intent: intent('succeeded', charge, 5_000) }));

        expect(result).toEqual({ kind: 'none' });
      });
    });

    describe('when it is the captured intent', () => {
      it('does nothing', () => {
        const result = decideReconciliation(facts({ intent: succeeded, bid: ledger({ capturedIntentId: id }) }));

        expect(result).toEqual({ kind: 'none' });
      });
    });

    describe('when another intent was captured for the bid', () => {
      it('flags a duplicate', () => {
        const result = decideReconciliation(facts({ intent: succeeded, bid: ledger({ capturedIntentId: other }) }));

        expect(result).toEqual({ kind: 'flag', code: 'duplicate_charge' });
      });
    });

    describe.each([['PAYMENT_PENDING'], ['PAYMENT_ACTION_REQUIRED']] as const)(
      'when the winner is still collecting (%s)',
      (auctionOutcome) => {
        it('does nothing', () => {
          const bid = ledger({ bidStatus: 'WON', auctionOutcome });

          expect(decideReconciliation(facts({ intent: succeeded, bid }))).toEqual({ kind: 'none' });
        });
      },
    );

    describe('when the bid failed to pay', () => {
      it('flags a stray charge', () => {
        const bid = ledger({ bidStatus: 'PAYMENT_FAILED', auctionOutcome: 'OTHER' });

        expect(decideReconciliation(facts({ intent: succeeded, bid }))).toEqual({ kind: 'flag', code: 'stray_charge' });
      });
    });

    describe('when the bid cannot be found', () => {
      it('flags an unknown charge', () => {
        const result = decideReconciliation(facts({ intent: succeeded }));

        expect(result).toEqual({ kind: 'flag', code: 'unknown_charge' });
      });
    });

    describe('when an orphan hold was captured', () => {
      it('flags a stray charge', () => {
        const result = decideReconciliation(facts({ intent: intent('succeeded') }));

        expect(result).toEqual({ kind: 'flag', code: 'stray_charge' });
      });
    });
  });

  describe('when a charge is processing for a failed payer', () => {
    it('flags it', () => {
      const bid = ledger({ bidStatus: 'PAYMENT_FAILED', auctionOutcome: 'OTHER' });

      expect(decideReconciliation(facts({ intent: intent('processing', charge), bid }))).toEqual({
        kind: 'flag',
        code: 'processing_stray',
      });
    });
  });

  describe('when the hold was authorized, captured and refunded', () => {
    const types: IntentLedger['types'] = ['AUTHORIZED', 'CAPTURED', 'REFUNDED'];

    describe('when stripe shows it canceled', () => {
      it('does nothing', () => {
        const result = decideReconciliation(facts({ intent: intent('canceled'), ledger: ledger({ types }) }));

        expect(result).toEqual({ kind: 'none' });
      });
    });

    describe('when stripe shows it succeeded', () => {
      it('does nothing', () => {
        const paid = ledger({ types, bidStatus: 'WON', capturedIntentId: id });

        expect(decideReconciliation(facts({ intent: intent('succeeded'), ledger: paid }))).toEqual({ kind: 'none' });
      });
    });
  });

  describe('when the intent needs customer action', () => {
    it('does nothing', () => {
      expect(decideReconciliation(facts({ intent: intent('requires_action') }))).toEqual({ kind: 'none' });
    });
  });
});
