export const COMMON_TIMEZONES: readonly string[] = [
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Amsterdam',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Singapore',
  'Australia/Sydney',
  'UTC',
];

export function isValidTimezone(name: string): boolean {
  if (name.trim() === '') {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });

    return true;
  } catch {
    return false;
  }
}

export function defaultTimezone(): string {
  const resolved = new Intl.DateTimeFormat().resolvedOptions().timeZone;

  return isValidTimezone(resolved) ? resolved : 'UTC';
}
