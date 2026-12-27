import { DIVISION_CODES } from '../results/results-types.ts';
import { checkRaceInstant } from './race-instant.ts';
import { isValidTimezone } from './timezone-options.ts';

export type LogEntryField = 'race' | 'name' | 'location' | 'date' | 'time' | 'timezone' | 'division';
export type FieldErrors = Partial<Record<LogEntryField, string>>;

export interface LogEntryFormValues {
  source: 'catalogue' | 'manual' | 'none';
  name: string;
  location: string;
  date: string;
  time: string;
  timezone: string;
  division: string;
}

export const FIELD_ORDER: readonly LogEntryField[] = [
  'race',
  'name',
  'location',
  'date',
  'time',
  'timezone',
  'division',
];

const MAX_TEXT_LENGTH = 120;
const EARLIEST_DATE = '2017-01-01';
const MAX_YEARS_AHEAD = 2;

function textError(value: string, label: string): string | null {
  const trimmed = value.trim();

  if (trimmed === '') {
    return `Enter the ${label}.`;
  }

  return trimmed.length > MAX_TEXT_LENGTH ? `Keep the ${label} under ${MAX_TEXT_LENGTH} characters.` : null;
}

function latestDate(now: Date): string {
  const limit = new Date(now);

  limit.setUTCFullYear(limit.getUTCFullYear() + MAX_YEARS_AHEAD);

  return limit.toISOString().slice(0, 10);
}

function dateError(date: string, now: Date): string | null {
  if (date === '') {
    return 'Choose the race date.';
  }

  if (date < EARLIEST_DATE || date > latestDate(now)) {
    return 'Choose a race date from 2017 up to two years ahead.';
  }

  return null;
}

function validateManualDetails(values: LogEntryFormValues, now: Date): FieldErrors {
  const errors: FieldErrors = {};
  const nameProblem = textError(values.name, 'race name');
  const locationProblem = textError(values.location, 'race location');
  const dateProblem = dateError(values.date, now);

  if (nameProblem != null) {
    errors.name = nameProblem;
  }

  if (locationProblem != null) {
    errors.location = locationProblem;
  }

  if (dateProblem != null) {
    errors.date = dateProblem;
  }

  if (values.time === '') {
    errors.time = 'Choose the start time.';
  }

  if (!isValidTimezone(values.timezone)) {
    errors.timezone = 'Choose a time zone from the list, for example Europe/Paris.';
  } else if (dateProblem == null && values.time !== '') {
    const check = checkRaceInstant({ date: values.date, time: values.time, timezone: values.timezone });

    if (!check.ok && check.reason === 'gap') {
      errors.time = 'That time does not exist on that day in this time zone. Pick another time.';
    }

    if (!check.ok && check.reason === 'ambiguous') {
      errors.time = 'That time happens twice when the clocks change. Pick a time outside the repeated hour.';
    }
  }

  return errors;
}

export function validateLogEntry(values: LogEntryFormValues, now: Date = new Date()): FieldErrors {
  const errors: FieldErrors = values.source === 'manual' ? validateManualDetails(values, now) : {};

  if (values.source === 'none') {
    errors.race = 'Choose a race from the list or add your own.';
  }

  if (!(DIVISION_CODES as readonly string[]).includes(values.division)) {
    errors.division = 'Choose your division.';
  }

  return errors;
}
