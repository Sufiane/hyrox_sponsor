import { disputeOutcome } from './dispute-errors.ts';

describe('disputeOutcome', () => {
  it.each(['dispute_already_open', 'dispute_not_eligible', 'auction_not_found'])('refetches on %s', (code) => {
    expect(disputeOutcome(code, 409).kind).toBe('refetch');
  });

  it.each(['reason_required', 'validation_failed'])('shows %s inline', (code) => {
    expect(disputeOutcome(code, 400).kind).toBe('inline');
  });

  it('signs out when the token is rejected', () => {
    expect(disputeOutcome('bidder_token_required', 401).kind).toBe('signed_out');
  });

  it('asks to retry when throttled', () => {
    expect(disputeOutcome('anything', 429)).toMatchObject({
      kind: 'retry',
      message: expect.stringContaining('Too many'),
    });
  });

  it('asks to retry on network failure', () => {
    expect(disputeOutcome('request_failed', 502).kind).toBe('retry');
  });
});
