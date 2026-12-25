import { ATHLETE_SEARCH_QUERY_MAX_LENGTH, ATHLETE_SEARCH_QUERY_PATTERN } from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';

export type SearchTerm = { first: string; lastInitial: string | null };

export function parseSearchTerm(raw: string | undefined): SearchTerm | null {
  const tokens = (raw ?? '').split(/\s+/).filter((token) => token !== '');

  if (tokens.length === 0) {
    return null;
  }

  const joined = tokens.join(' ');

  if (joined.length > ATHLETE_SEARCH_QUERY_MAX_LENGTH || !ATHLETE_SEARCH_QUERY_PATTERN.test(joined)) {
    throw new InvalidValueError('search_query_invalid');
  }

  const last = tokens.length > 1 ? tokens[tokens.length - 1] : null;

  return { first: tokens[0], lastInitial: last == null ? null : Array.from(last)[0].toLocaleUpperCase() };
}
