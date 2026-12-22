import { approvedAwaitingPayout, heldBeforeOpen } from './payout-hold-filters';

describe('payout hold filters', () => {
  describe('heldBeforeOpen', () => {
    it('matches scheduled auctions past their open time and before their close time', () => {
      const now = new Date('2026-12-22T10:00:00.000Z');

      expect(heldBeforeOpen(now)).toEqual({ status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } });
    });
  });

  describe('approvedAwaitingPayout', () => {
    it('matches closed auctions with an approved and reviewed proof', () => {
      expect(approvedAwaitingPayout()).toEqual({
        status: 'CLOSED',
        outcome: 'PROOF_APPROVED',
        sponsorshipProof: { reviewedAt: { not: null } },
      });
    });
  });
});
