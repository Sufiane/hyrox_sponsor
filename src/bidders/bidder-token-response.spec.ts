import type { BidderToken } from '../common/bidder-token';
import { toBidderTokenResponse } from './bidder-token-response';

describe('toBidderTokenResponse', () => {
  describe('when mapping a result', () => {
    it('returns the token and ISO expiry', () => {
      const response = toBidderTokenResponse({
        bidderToken: 'new.signed.token' as BidderToken,
        bidderTokenExpiresAt: new Date('2026-11-29T12:00:00.000Z'),
      });

      expect(response).toEqual({
        bidderToken: 'new.signed.token',
        bidderTokenExpiresAt: '2026-11-29T12:00:00.000Z',
      });
    });
  });
});
