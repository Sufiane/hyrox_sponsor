const MESSAGES: Record<string, string> = {
  proof_not_found: 'This proof could not be found.',
  proof_not_pending: 'This proof was already reviewed by someone else.',
  proof_not_awaiting: 'This sponsorship is no longer waiting for proof.',
  proof_media_changed: 'The athlete submitted new media.',
  proof_review_conflict: 'This proof was already reviewed by someone else.',
  validation_failed: 'Check the details and try again.',
  rejection_reason_required: 'A reason is required to reject this proof.',
  invalid_token: 'Your session has expired. Sign in again.',
  not_authenticated: 'Sign in again to continue.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export function staffProofErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
