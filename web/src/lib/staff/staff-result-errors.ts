const MESSAGES: Record<string, string> = {
  race_result_not_found: 'This race result could not be found.',
  result_not_pending: 'This result was already reviewed by someone else.',
  result_changed: 'The athlete resubmitted this result.',
  rejection_reason_required: 'A reason is required to reject this result.',
  validation_failed: 'Check the details and try again.',
  invalid_token: 'Your session has expired. Sign in again.',
  not_authenticated: 'Sign in again to continue.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export const STAFF_RESULT_STALE_CODES: ReadonlySet<string> = new Set([
  'race_result_not_found',
  'result_not_pending',
  'result_changed',
]);

export function staffResultErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
