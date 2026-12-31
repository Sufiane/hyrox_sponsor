const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  invalid_token: 'Your session has expired. Sign in again.',
  invalid_refresh_token: 'Your session has expired. Sign in again.',
  password_reset_token_invalid: 'This reset link is invalid or has expired. Request a new one.',
  validation_failed: 'Check the highlighted fields and try again.',
};

export function staffAuthErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
