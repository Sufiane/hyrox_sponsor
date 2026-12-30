import { canRaiseDispute, type CanRaiseDisputeInput } from './can-raise-dispute';

function input(overrides: Partial<CanRaiseDisputeInput> = {}): CanRaiseDisputeInput {
  return {
    isWinner: true,
    outcome: 'PROOF_APPROVED',
    proofReviewStatus: 'APPROVED',
    latestDisputeStatus: null,
    ...overrides,
  };
}

describe('canRaiseDispute', () => {
  describe('when everything is in place', () => {
    it('is true', () => {
      expect(canRaiseDispute(input())).toBe(true);
    });
  });

  describe('when the bidder is not the winner', () => {
    it('is false', () => {
      expect(canRaiseDispute(input({ isWinner: false }))).toBe(false);
    });
  });

  describe('when the outcome is AWAITING_PROOF', () => {
    it('is false', () => {
      expect(canRaiseDispute(input({ outcome: 'AWAITING_PROOF', proofReviewStatus: null }))).toBe(false);
    });
  });

  describe('when the outcome is past the dispute window', () => {
    it.each(['DISPUTED', 'COMPLETED', 'REFUNDED'] as const)('is false for %s', (outcome) => {
      expect(canRaiseDispute(input({ outcome }))).toBe(false);
    });
  });

  describe('when a dispute is open', () => {
    it('is false', () => {
      expect(canRaiseDispute(input({ latestDisputeStatus: 'OPEN' }))).toBe(false);
    });
  });

  describe('when a dispute is in arbitration', () => {
    it('is false', () => {
      expect(canRaiseDispute(input({ latestDisputeStatus: 'ARBITRATION' }))).toBe(false);
    });
  });

  describe('when the only disputes are resolved', () => {
    it.each(['RESOLVED_REFUND', 'RESOLVED_UPHELD'] as const)('is true after %s', (latestDisputeStatus) => {
      expect(canRaiseDispute(input({ latestDisputeStatus }))).toBe(true);
    });
  });

  describe('when the proof is not approved despite the outcome', () => {
    it.each([null, 'PENDING', 'REJECTED'] as const)('is false for proof %s', (proofReviewStatus) => {
      expect(canRaiseDispute(input({ proofReviewStatus }))).toBe(false);
    });
  });
});
