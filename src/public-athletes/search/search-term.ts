import { ATHLETE_SEARCH_QUERY_MAX_LENGTH, ATHLETE_SEARCH_QUERY_PATTERN } from '@hyrox-sponsor/shared/athlete-search';
import { InvalidValueError } from '../../common/domain-error';

export const SEARCH_TERM_MAX_TOKENS = 5;

export type SearchTerm = { tokens: string[] };

export function parseSearchTerm(raw: string | undefined): SearchTerm | null {
  const tokens = (raw ?? '').split(/\s+/).filter((token) => token !== '');

  if (tokens.length === 0) {
    return null;
  }

  const joined = tokens.join(' ');

  if (
    tokens.length > SEARCH_TERM_MAX_TOKENS ||
    joined.length > ATHLETE_SEARCH_QUERY_MAX_LENGTH ||
    !ATHLETE_SEARCH_QUERY_PATTERN.test(joined)
  ) {
    throw new InvalidValueError('search_query_invalid');
  }

  return { tokens };
}
