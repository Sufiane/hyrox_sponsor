import { deriveStanding } from './bidder-standing';

describe('deriveStanding', () => {
  describe('when the bid is LEADING', () => {
    describe('and the auction is not closed', () => {
      it('is leading for OPEN and SCHEDULED', () => {
        expect(deriveStanding('LEADING', 'OPEN', 'PENDING')).toBe('leading');
        expect(deriveStanding('LEADING', 'SCHEDULED', 'PENDING')).toBe('leading');
      });
    });

    describe('and the auction is closed', () => {
      it('is pending_result', () => {
        expect(deriveStanding('LEADING', 'CLOSED', 'PENDING')).toBe('pending_result');
      });
    });
  });

  describe('when the bid is OUTBID', () => {
    it('is outbid whatever the auction state', () => {
      expect(deriveStanding('OUTBID', 'OPEN', 'PENDING')).toBe('outbid');
      expect(deriveStanding('OUTBID', 'CLOSED', 'AWAITING_PROOF')).toBe('outbid');
    });
  });

  describe('when the bid is WON', () => {
    describe('and the auction outcome is REFUNDED', () => {
      it('is refunded', () => {
        expect(deriveStanding('WON', 'CLOSED', 'REFUNDED')).toBe('refunded');
      });
    });

    describe('and the auction outcome is FORFEITED_FEE', () => {
      it('is refunded', () => {
        expect(deriveStanding('WON', 'CLOSED', 'FORFEITED_FEE')).toBe('refunded');
      });
    });

    describe('and the auction outcome is anything else', () => {
      it('is won', () => {
        expect(deriveStanding('WON', 'CLOSED', 'AWAITING_PROOF')).toBe('won');
        expect(deriveStanding('WON', 'CLOSED', 'DISPUTED')).toBe('won');
        expect(deriveStanding('WON', 'CLOSED', 'COMPLETED')).toBe('won');
      });
    });
  });

  describe('when the bid is LOST', () => {
    it('is lost', () => {
      expect(deriveStanding('LOST', 'CLOSED', 'NO_SALE')).toBe('lost');
    });
  });

  describe('when the bid is PAYMENT_FAILED', () => {
    it('is payment_failed', () => {
      expect(deriveStanding('PAYMENT_FAILED', 'CLOSED', 'PAYMENT_FAILED')).toBe('payment_failed');
    });
  });
});
