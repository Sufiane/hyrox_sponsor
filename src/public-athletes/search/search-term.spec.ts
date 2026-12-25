import { parseSearchTerm } from './search-term';

describe('parseSearchTerm', () => {
  describe('when the query is absent or blank', () => {
    it.each([undefined, '', '   '])('returns null for %j', (raw) => {
      expect(parseSearchTerm(raw)).toBeNull();
    });
  });

  describe('when the query is one token', () => {
    it('returns the first name only', () => {
      expect(parseSearchTerm('  Sam ')).toEqual({ first: 'Sam', lastInitial: null });
    });
  });

  describe('when the query has a surname', () => {
    it('keeps only the surname initial', () => {
      expect(parseSearchTerm('Sam   Kowalski')).toEqual({ first: 'Sam', lastInitial: 'K' });
    });

    it('uses the last token for the initial', () => {
      expect(parseSearchTerm('Mary Jane Smith')).toEqual({ first: 'Mary', lastInitial: 'S' });
    });

    it('upper-cases an accented initial', () => {
      expect(parseSearchTerm('Zoe émile')).toEqual({ first: 'Zoe', lastInitial: 'É' });
    });
  });

  describe('when the query has disallowed characters', () => {
    it.each(['100%', 'a_b', 'sam1', '<b>'])('rejects %s', (raw) => {
      expect(() => parseSearchTerm(raw)).toThrow('search_query_invalid');
    });
  });

  describe('when the query is too long', () => {
    it('rejects it', () => {
      expect(() => parseSearchTerm('a'.repeat(51))).toThrow('search_query_invalid');
    });
  });
});
