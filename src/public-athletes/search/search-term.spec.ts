import { parseSearchTerm } from './search-term';

describe('parseSearchTerm', () => {
  describe('when the query is absent or blank', () => {
    it.each([undefined, '', '   '])('returns null for %j', (raw) => {
      expect(parseSearchTerm(raw)).toBeNull();
    });
  });

  describe('when the query is one token', () => {
    it('returns that token', () => {
      expect(parseSearchTerm('  Sam ')).toEqual({ tokens: ['Sam'] });
    });
  });

  describe('when the query has several tokens', () => {
    it('splits on any whitespace and keeps order', () => {
      expect(parseSearchTerm('kowal   sam')).toEqual({ tokens: ['kowal', 'sam'] });
    });

    it('keeps accented tokens as typed', () => {
      expect(parseSearchTerm('Zoe émile')).toEqual({ tokens: ['Zoe', 'émile'] });
    });
  });

  describe('when the query has five tokens', () => {
    it('accepts it', () => {
      expect(parseSearchTerm('a b c d e')?.tokens).toHaveLength(5);
    });
  });

  describe('when the query has more than five tokens', () => {
    it('rejects it', () => {
      expect(() => parseSearchTerm('a b c d e f')).toThrow('search_query_invalid');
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
