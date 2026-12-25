import { athleteId } from '../../common/ids';
import { decodeSearchCursor, encodeSearchCursor } from './athlete-search-cursor';

function encodeRaw(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

describe('athlete search cursor', () => {
  const id = athleteId('athlete-1');

  describe('when the sort is name', () => {
    it('round trips a string value', () => {
      const cursor = { sort: 'name' as const, value: 'Sam Kay', id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the sort is sponsored', () => {
    it('round trips a numeric value', () => {
      const cursor = { sort: 'sponsored' as const, value: 5_000, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the cursor is not base64 json', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor('%%%not-a-cursor')).toThrow('cursor_invalid');
    });
  });

  describe('when the sort is unknown', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'trust', value: 'x', id: 'a' }))).toThrow('cursor_invalid');
    });
  });

  describe('when the value type does not match the sort', () => {
    it('throws cursor_invalid for a string with sponsored', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'sponsored', value: 'x', id: 'a' }))).toThrow('cursor_invalid');
    });

    it('throws cursor_invalid for a number with name', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', value: 5, id: 'a' }))).toThrow('cursor_invalid');
    });

    it('throws cursor_invalid for a fractional sponsored value', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'sponsored', value: 1.5, id: 'a' }))).toThrow('cursor_invalid');
    });
  });

  describe('when the id is missing', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', value: 'x' }))).toThrow('cursor_invalid');
    });
  });
});
