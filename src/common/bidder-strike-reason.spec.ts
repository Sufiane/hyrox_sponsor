import { describe, expect, it } from 'vitest';
import { BIDDER_STRIKE_REASON, isBidderStrikeReason } from './bidder-strike-reason';

describe('isBidderStrikeReason', () => {
  describe('when the value is a known reason', () => {
    it.each(Object.values(BIDDER_STRIKE_REASON))('accepts %s', (reason) => {
      expect(isBidderStrikeReason(reason)).toBe(true);
    });
  });

  describe('when the value is unknown', () => {
    it('rejects it', () => {
      expect(isBidderStrikeReason('proof_missed_deadline')).toBe(false);
    });
  });
});
