const GENERIC_MESSAGE = 'Something went wrong. Try again.';
const TOO_LARGE_MESSAGE = 'That file is larger than 10 MB. Choose a smaller one.';

const MESSAGES: Record<string, string> = {
  race_entry_date_conflict: 'You already have an entry for this race on that date.',
  athlete_banned: 'This account is suspended.',
  validation_failed: 'Check the race details and try again.',
  athlete_mismatch: 'Sign in again to continue.',
  not_authenticated: 'Sign in again to continue.',
  invalid_token: 'Sign in again to continue.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
  document_missing: 'Choose a file to upload.',
  document_too_large: TOO_LARGE_MESSAGE,
  document_type_unsupported: 'Use a JPEG, PNG, WebP or PDF file.',
  race_entry_already_verified: 'This entry is already verified. You do not need to upload anything else.',
  race_already_started:
    'This race has already started, so new documents cannot be uploaded. Contact support if you need help.',
  race_entry_not_found: 'We could not find that race entry on your account.',
  upload_timeout: 'The upload took too long. Check your connection and try again.',
  verification_state_changed: 'This entry changed while you were uploading. Reload the page and try again.',
};

const FINAL_UPLOAD_ERRORS: readonly string[] = ['race_entry_already_verified', 'race_already_started'];

export function entryErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  if (status === 413) {
    return TOO_LARGE_MESSAGE;
  }

  if (code === 'request_failed' && status != null && status >= 400 && status < 500) {
    return 'Check what you entered and try again.';
  }

  if (status != null && status >= 500 && MESSAGES[code] == null) {
    return 'Something went wrong on our side. Try again in a moment.';
  }

  return MESSAGES[code] ?? GENERIC_MESSAGE;
}

export function isFinalUploadError(code: string): boolean {
  return FINAL_UPLOAD_ERRORS.includes(code);
}
