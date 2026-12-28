const MESSAGES: Record<string, string> = {
  race_entry_not_found: 'This bib entry could not be found.',
  verification_document_not_found: 'This entry has no bib document to review.',
  verification_not_pending: 'This bib was already reviewed by someone else.',
  verification_document_changed: 'The athlete uploaded a new document.',
  rejection_reason_required: 'A reason is required to reject this bib.',
  validation_failed: 'Check the details and try again.',
  invalid_token: 'Your session has expired. Sign in again.',
  not_authenticated: 'Sign in again to continue.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export const STAFF_BIB_STALE_CODES: ReadonlySet<string> = new Set([
  'race_entry_not_found',
  'verification_not_pending',
  'verification_document_changed',
]);

export function staffBibErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
