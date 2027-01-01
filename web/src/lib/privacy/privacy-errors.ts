const MESSAGES: Record<string, string> = {
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export function privacyErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Try again in a minute.';
  }

  return MESSAGES[code] ?? 'We could not prepare your export. Try again.';
}
