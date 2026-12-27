import { bidError } from './bid-errors.ts';

describe('bidError', () => {
  describe('when the code is known', () => {
    it.each([
      ['bid_below_minimum', 400, 'refresh'],
      ['auction_not_open', 409, 'refresh'],
      ['auction_not_found', 404, 'refresh'],
      ['already_leading', 409, 'already_leading'],
      ['card_required', 402, 'needs_card'],
      ['bidder_token_required', 401, 'needs_card'],
      ['card_declined', 402, 'card_declined'],
      ['self_bid_not_allowed', 403, 'self_bid'],
      ['stripe_unavailable', 502, 'retry'],
      ['stripe_misconfigured', 502, 'retry'],
      ['request_failed', 502, 'retry'],
      ['bid_above_maximum', 400, 'generic'],
      ['stripe_request_rejected', 422, 'generic'],
      ['validation_failed', 400, 'generic'],
    ])('maps %s (%i) to %s', (code, status, kind) => {
      expect(bidError(code, status).kind).toBe(kind);
    });

    it('gives the decline message the plan promises', () => {
      expect(bidError('card_declined', 402).message).toBe('Your card was declined. The bid was not placed.');
    });
  });

  describe('when the status is 429', () => {
    it('is throttled whatever the code', () => {
      expect(bidError('anything', 429).kind).toBe('throttled');
    });
  });

  describe('when the code is unknown', () => {
    it('is retry for a 502', () => {
      expect(bidError('weird', 502).kind).toBe('retry');
    });

    it('is generic otherwise', () => {
      expect(bidError('weird', 500)).toEqual({ kind: 'generic', message: 'Something went wrong. Try again.' });
    });
  });
});
