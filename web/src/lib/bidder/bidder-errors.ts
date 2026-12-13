const MESSAGES: Record<string, string> = {
  email_invalid: 'Enter a valid email address.',
  validation_failed: 'Enter a valid email address.',
  bidder_token_required: 'This email already has a saved card on another device. Use that device to continue.',
  bidder_stripe_customer_conflict: 'Your payment profile is being set up. Wait a moment and try again.',
  setup_intent_not_succeeded: 'Your card is still being confirmed. Try again in a moment.',
  card_not_saved: 'We could not save this card. Try a different card.',
  stripe_unavailable: 'Our payment provider is unavailable right now. Try again shortly.',
  bidder_recovery_link_invalid: 'This link has expired or was already used. Request a new one.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export function bidderErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
