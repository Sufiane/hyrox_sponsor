import { BIDDER_DISPUTE_STATES, BIDDER_PROOF_STATES, BIDDER_STANDINGS } from './bidder-portal.ts';

describe('bidder portal constants', () => {
  describe('when listing standings', () => {
    it('contains exactly the portal standings', () => {
      expect([...BIDDER_STANDINGS]).toEqual([
        'leading',
        'pending_result',
        'outbid',
        'won',
        'lost',
        'refunded',
        'payment_failed',
      ]);
    });
  });

  describe('when listing proof states', () => {
    it('contains exactly the portal proof states', () => {
      expect([...BIDDER_PROOF_STATES]).toEqual(['none', 'pending', 'approved', 'rejected']);
    });
  });

  describe('when listing dispute states', () => {
    it('contains exactly the portal dispute states', () => {
      expect([...BIDDER_DISPUTE_STATES]).toEqual([
        'disputed',
        'under_arbitration',
        'resolved_refunded',
        'resolved_upheld',
      ]);
    });
  });
});
