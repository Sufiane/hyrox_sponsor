const MESSAGES: Record<string, string> = {
  race_duplicate: 'A race with this name, date and timezone already exists.',
  race_not_found: 'This race could not be found.',
  race_has_entries: 'Name, date and timezone cannot change once athletes have entries.',
  race_division_in_use: 'A division you removed still has athlete entries.',
  race_archived: 'Archived races cannot be edited. Unarchive it first.',
  race_already_archived: 'This race is already archived.',
  race_not_archived: 'This race is not archived.',
  validation_failed: 'Check the details and try again. The date must be within two years and the timezone valid.',
  iana_timezone_invalid: 'Timezone is not valid. Use an IANA name such as Europe/London.',
  country_invalid: 'Country is not valid. Pick one from the list.',
  invalid_token: 'Your session has expired. Sign in again.',
  not_authenticated: 'Sign in again to continue.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export const STAFF_RACE_STALE_CODES: ReadonlySet<string> = new Set([
  'race_not_found',
  'race_archived',
  'race_already_archived',
  'race_not_archived',
]);

export function staffRaceErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
