import { athleteId } from '../../common/ids';
import { decodeSearchCursor, encodeSearchCursor } from './athlete-search-cursor';

function encodeRaw(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

describe('athlete search cursor', () => {
  const id = athleteId('athlete-1');

  describe('when the sort is name', () => {
    it('round trips a string value', () => {
      const cursor = { sort: 'name' as const, order: 'asc' as const, value: 'Sam Kay', id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the sort is sponsored', () => {
    it('round trips a numeric value', () => {
      const cursor = { sort: 'sponsored' as const, order: 'desc' as const, value: 5_000, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the sort is soonest', () => {
    it('round trips an iso date value', () => {
      const cursor = { sort: 'soonest' as const, order: 'asc' as const, value: '2026-12-30T08:00:00.000Z', id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });

    it('round trips the null group', () => {
      const cursor = { sort: 'soonest' as const, order: 'desc' as const, value: null, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });

    it('throws cursor_invalid for a non-iso string', () => {
      expect(() =>
        decodeSearchCursor(encodeRaw({ sort: 'soonest', order: 'asc', value: 'tomorrow', id: 'a' })),
      ).toThrow('cursor_invalid');
    });
  });

  describe('when the order is missing or unknown', () => {
    it.each([undefined, 'up'])('throws cursor_invalid for %s', (order) => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', order, value: 'x', id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the cursor is not base64 json', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor('%%%not-a-cursor')).toThrow('cursor_invalid');
    });
  });

  describe('when the sort is unknown', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'trust', order: 'asc', value: 'x', id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the value type does not match the sort', () => {
    it('throws cursor_invalid for a string with sponsored', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'sponsored', order: 'desc', value: 'x', id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });

    it('throws cursor_invalid for a number with name', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', order: 'asc', value: 5, id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });

    it('throws cursor_invalid for a fractional sponsored value', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'sponsored', order: 'desc', value: 1.5, id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the id is missing', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', order: 'asc', value: 'x' }))).toThrow('cursor_invalid');
    });
  });
});
