import {
  ATHLETE_SEARCH_ORDERS,
  ATHLETE_SEARCH_SORTS,
  type AthleteSearchOrder,
  type AthleteSearchSort,
} from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';
import { athleteId, type AthleteId } from '../../common/ids';

export type SearchCursor = {
  sort: AthleteSearchSort;
  order: AthleteSearchOrder;
  value: string | number | null;
  id: AthleteId;
};

type RawCursor = { sort?: unknown; order?: unknown; value?: unknown; id?: unknown };

export function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(
    JSON.stringify({ sort: cursor.sort, order: cursor.order, value: cursor.value, id: cursor.id }),
  ).toString('base64url');
}

function isSort(value: unknown): value is AthleteSearchSort {
  return (ATHLETE_SEARCH_SORTS as readonly unknown[]).includes(value);
}

function isOrder(value: unknown): value is AthleteSearchOrder {
  return (ATHLETE_SEARCH_ORDERS as readonly unknown[]).includes(value);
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

  return value === null || isIsoDate(value);
}

export function decodeSearchCursor(raw: string): SearchCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as RawCursor;

    if (
      !isSort(parsed.sort) ||
      !isOrder(parsed.order) ||
      !valueMatchesSort(parsed.sort, parsed.value) ||
      typeof parsed.id !== 'string'
    ) {
      throw new InvalidValueError('cursor_invalid');
    }

    return { sort: parsed.sort, order: parsed.order, value: parsed.value, id: athleteId(parsed.id) };
  } catch {
    throw new InvalidValueError('cursor_invalid');
  }
}
