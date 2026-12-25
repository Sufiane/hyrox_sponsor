import { ATHLETE_SEARCH_SORTS, type AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';
import { athleteId, type AthleteId } from '../../common/ids';

export type SearchCursor = { sort: AthleteSearchSort; value: string | number; id: AthleteId };

type RawCursor = { sort?: unknown; value?: unknown; id?: unknown };

export function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify({ sort: cursor.sort, value: cursor.value, id: cursor.id })).toString('base64url');
}

function isSort(value: unknown): value is AthleteSearchSort {
  return (ATHLETE_SEARCH_SORTS as readonly unknown[]).includes(value);
}

function valueMatchesSort(raw: RawCursor): raw is { sort: AthleteSearchSort; value: string | number; id?: unknown } {
  if (raw.sort === 'name') {
    return typeof raw.value === 'string';
  }

  return raw.sort === 'sponsored' && typeof raw.value === 'number' && Number.isInteger(raw.value);
}

export function decodeSearchCursor(raw: string): SearchCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as RawCursor;

    if (!isSort(parsed.sort) || !valueMatchesSort(parsed) || typeof parsed.id !== 'string') {
      throw new InvalidValueError('cursor_invalid');
    }

    return { sort: parsed.sort, value: parsed.value, id: athleteId(parsed.id) };
  } catch {
    throw new InvalidValueError('cursor_invalid');
  }
}
