const MESSAGES: Record<string, string> = {
  bidder_token_required: 'Your session expired. Request a new sign-in link.',
  auction_not_found: 'We could not find that auction among your bids.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export function portalErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many requests. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
