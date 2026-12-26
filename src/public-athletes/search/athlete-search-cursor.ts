import {
  ATHLETE_SEARCH_DIRS,
  ATHLETE_SEARCH_SORTS,
  type AthleteSearchDir,
  type AthleteSearchSort,
} from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';
import { athleteId, type AthleteId } from '../../common/ids';

export type SearchCursor = {
  sort: AthleteSearchSort;
  dir: AthleteSearchDir;
  value: string | number | null;
  id: AthleteId;
};

type RawCursor = { sort?: unknown; dir?: unknown; value?: unknown; id?: unknown };

export function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(
    JSON.stringify({ sort: cursor.sort, dir: cursor.dir, value: cursor.value, id: cursor.id }),
  ).toString('base64url');
}

function isSort(value: unknown): value is AthleteSearchSort {
  return (ATHLETE_SEARCH_SORTS as readonly unknown[]).includes(value);
}

function isDir(value: unknown): value is AthleteSearchDir {
  return (ATHLETE_SEARCH_DIRS as readonly unknown[]).includes(value);
}

function isIsoDate(value: unknown): boolean {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function valueMatchesSort(sort: AthleteSearchSort, value: unknown): value is string | number | null {
  if (sort === 'name') {
    return typeof value === 'string';
  }

  if (sort === 'sponsored') {
    return typeof value === 'number' && Number.isInteger(value);
  }

  if (sort === 'trust') {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
  }

  if (sort === 'finish') {
    return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0);
  }

  return value === null || isIsoDate(value);
}

export function decodeSearchCursor(raw: string): SearchCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as RawCursor;

    if (
      !isSort(parsed.sort) ||
      !isDir(parsed.dir) ||
      !valueMatchesSort(parsed.sort, parsed.value) ||
      typeof parsed.id !== 'string'
    ) {
      throw new InvalidValueError('cursor_invalid');
    }

    return { sort: parsed.sort, dir: parsed.dir, value: parsed.value, id: athleteId(parsed.id) };
  } catch {
    throw new InvalidValueError('cursor_invalid');
  }
}
