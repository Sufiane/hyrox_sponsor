import type { StaffRace, StaffRaceInput } from './staff-race-types.ts';

const DATETIME_LOCAL_LENGTH = 16;

export const EMPTY_INPUT: StaffRaceInput = {
  name: '',
  date: '',
  timezone: '',
  location: '',
  venue: '',
  country: '',
  divisions: [],
  resultSource: 'MANUAL_PROOF',
};

export function divisionLabel(code: string): string {
  return code
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function toDatetimeLocal(iso: string): string {
  return new Date(iso).toISOString().slice(0, DATETIME_LOCAL_LENGTH);
}

export function fromDatetimeLocal(value: string): string {
  return `${value}:00.000Z`;
}

export function raceToInput(race: StaffRace): StaffRaceInput {
  return {
    name: race.name,
    date: toDatetimeLocal(race.date),
    timezone: race.timezone,
    location: race.location,
    venue: race.venue ?? '',
    country: race.country ?? '',
    divisions: [...race.divisions],
    resultSource: race.resultSource,
  };
}

export function toPayload(input: StaffRaceInput): StaffRaceInput {
  return {
    ...input,
    name: input.name.trim(),
    timezone: input.timezone.trim(),
    location: input.location.trim(),
    venue: input.venue.trim(),
    date: fromDatetimeLocal(input.date),
  };
}

export function buildPatch(original: StaffRaceInput, edited: StaffRaceInput): Partial<StaffRaceInput> {
  const before = toPayload(original);
  const after = toPayload(edited);
  const patch: Partial<StaffRaceInput> = {};

  if (before.name !== after.name) {
    patch.name = after.name;
  }

  if (before.date !== after.date) {
    patch.date = after.date;
  }

  if (before.timezone !== after.timezone) {
    patch.timezone = after.timezone;
  }

  if (before.location !== after.location) {
    patch.location = after.location;
  }

  if (before.venue !== after.venue) {
    patch.venue = after.venue;
  }

  if (before.country !== after.country) {
    patch.country = after.country;
  }

  if (before.resultSource !== after.resultSource) {
    patch.resultSource = after.resultSource;
  }

  if ([...before.divisions].sort().join() !== [...after.divisions].sort().join()) {
    patch.divisions = after.divisions;
  }

  return patch;
}
