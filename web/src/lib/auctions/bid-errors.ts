export type BidErrorKind =
  'refresh' | 'already_leading' | 'needs_card' | 'card_declined' | 'self_bid' | 'retry' | 'throttled' | 'generic';

export interface BidError {
  kind: BidErrorKind;
  message: string;
}

const BAD_GATEWAY = 502;
const TOO_MANY_REQUESTS = 429;

const KNOWN: Record<string, BidError> = {
  bid_below_minimum: {
    kind: 'refresh',
    message: 'The minimum bid changed. Check the new minimum and bid again.',
  },
  auction_not_open: { kind: 'refresh', message: 'This auction is not open for bids right now.' },
  auction_not_found: { kind: 'refresh', message: 'This auction is no longer available.' },
  already_leading: { kind: 'already_leading', message: 'You already hold the high bid.' },
  card_required: { kind: 'needs_card', message: 'Add a card to place a bid.' },
  bidder_token_required: { kind: 'needs_card', message: 'Your session expired. Add your email and card again.' },
  card_declined: { kind: 'card_declined', message: 'Your card was declined. The bid was not placed.' },
  self_bid_not_allowed: { kind: 'self_bid', message: 'You cannot bid on your own spot.' },
  stripe_unavailable: { kind: 'retry', message: 'Our payment provider is unavailable. Try again shortly.' },
  stripe_misconfigured: { kind: 'retry', message: 'Our payment provider is unavailable. Try again shortly.' },
  request_failed: { kind: 'retry', message: 'We could not reach the server. Check your connection and try again.' },
  bid_above_maximum: { kind: 'generic', message: 'That bid is above the maximum of $1,000,000.' },
  tos_version_mismatch: {
    kind: 'generic',
    message: 'The terms were updated. Reload the page and try again.',
  },
};

export function bidError(code: string, status: number): BidError {
  if (status === TOO_MANY_REQUESTS) {
    return { kind: 'throttled', message: 'Too many bids. Wait a minute and try again.' };
  }

  const known = KNOWN[code];

  if (known != null) {
    return known;
  }

  if (status === BAD_GATEWAY) {
    return { kind: 'retry', message: 'We could not place the bid. Try again.' };
  }

  return { kind: 'generic', message: 'Something went wrong. Try again.' };
}
