import { payoutGateMessage } from './payout-gate-copy.ts';
import type { PayoutGateContext } from './payout-gate-copy.ts';

const CONTEXTS: PayoutGateContext[] = ['entries', 'proofs', 'home'];
const PROOFS_SENTENCE = 'You cannot be paid for an approved proof until payouts are set up.';

describe('payoutGateMessage', () => {
  describe('when status is READY', () => {
    it.each(CONTEXTS)('returns null for %s', (context) => {
      expect(payoutGateMessage('READY', context)).toBeNull();
    });
  });

  describe('when status is NOT_STARTED', () => {
    it('returns the setup message', () => {
      expect(payoutGateMessage('NOT_STARTED', 'entries')).toBe(
        'Set up payouts to get paid. Your auctions will not open until payouts are set up.',
      );
    });

    it('matches for home', () => {
      expect(payoutGateMessage('NOT_STARTED', 'home')).toBe(payoutGateMessage('NOT_STARTED', 'entries'));
    });

    it('adds the proofs sentence for proofs', () => {
      expect(payoutGateMessage('NOT_STARTED', 'proofs')).toBe(
        `Set up payouts to get paid. Your auctions will not open until payouts are set up. ${PROOFS_SENTENCE}`,
      );
    });
  });

  describe('when status is INCOMPLETE', () => {
    it('returns the finish message', () => {
      expect(payoutGateMessage('INCOMPLETE', 'entries')).toBe(
        'Finish payout setup. Your auctions will not open until it is complete.',
      );
    });

    it('adds the proofs sentence for proofs', () => {
      expect(payoutGateMessage('INCOMPLETE', 'proofs')).toMatch(new RegExp(`${PROOFS_SENTENCE}$`));
    });
  });

  describe('when status is RESTRICTED', () => {
    it('returns the attention message', () => {
      expect(payoutGateMessage('RESTRICTED', 'home')).toBe(
        'Payouts need attention. Fix your payout details so your auctions can open and you can be paid.',
      );
    });

    it('adds the proofs sentence for proofs', () => {
      expect(payoutGateMessage('RESTRICTED', 'proofs')).toMatch(new RegExp(`${PROOFS_SENTENCE}$`));
    });
  });
});
