import { athleteId } from '../../common/ids';
import { decodeSearchCursor, encodeSearchCursor } from './athlete-search-cursor';

function encodeRaw(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

describe('athlete search cursor', () => {
  const id = athleteId('athlete-1');

  describe('when the sort is name', () => {
    it('round trips a string value', () => {
      const cursor = { sort: 'name' as const, dir: 'asc' as const, value: 'Sam Kay', id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the sort is sponsored', () => {
    it('round trips a numeric value', () => {
      const cursor = { sort: 'sponsored' as const, dir: 'desc' as const, value: 5_000, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the sort is soonest', () => {
    it('round trips an iso date value', () => {
      const cursor = { sort: 'soonest' as const, dir: 'asc' as const, value: '2026-12-30T08:00:00.000Z', id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });

    it('round trips the null group', () => {
      const cursor = { sort: 'soonest' as const, dir: 'desc' as const, value: null, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });

    it('throws cursor_invalid for a non-iso string', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'soonest', dir: 'asc', value: 'tomorrow', id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the sort is trust', () => {
    it('round trips a score', () => {
      const cursor = { sort: 'trust' as const, dir: 'desc' as const, value: 65, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });

    it.each([null, 101, -1, 1.5, 'x'])('throws cursor_invalid for %s', (value) => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'trust', dir: 'desc', value, id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the sort is finish', () => {
    it.each([754, 0, null])('round trips %s', (value) => {
      const cursor = { sort: 'finish' as const, dir: 'asc' as const, value, id };

      expect(decodeSearchCursor(encodeSearchCursor(cursor))).toEqual(cursor);
    });

    it.each([-1, 1.5, '12'])('throws cursor_invalid for %s', (value) => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'finish', dir: 'asc', value, id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the dir is missing or unknown', () => {
    it.each([undefined, 'up'])('throws cursor_invalid for %s', (dir) => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', dir, value: 'x', id: 'a' }))).toThrow('cursor_invalid');
    });
  });

  describe('when the cursor is not base64 json', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor('%%%not-a-cursor')).toThrow('cursor_invalid');
    });
  });

  describe('when the sort is unknown', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'bogus', dir: 'asc', value: 'x', id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the value type does not match the sort', () => {
    it('throws cursor_invalid for a string with sponsored', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'sponsored', dir: 'desc', value: 'x', id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });

    it('throws cursor_invalid for a number with name', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', dir: 'asc', value: 5, id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });

    it('throws cursor_invalid for a fractional sponsored value', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'sponsored', dir: 'desc', value: 1.5, id: 'a' }))).toThrow(
        'cursor_invalid',
      );
    });
  });

  describe('when the id is missing', () => {
    it('throws cursor_invalid', () => {
      expect(() => decodeSearchCursor(encodeRaw({ sort: 'name', dir: 'asc', value: 'x' }))).toThrow('cursor_invalid');
    });
  });
});
