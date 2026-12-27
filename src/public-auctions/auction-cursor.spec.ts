import { InvalidValueError } from '../common/domain-error';
import { auctionId } from '../common/ids';
import { decodeAuctionCursor, encodeAuctionCursor } from './auction-cursor';

function raw(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('auction cursor', () => {
  describe('when a cursor round-trips', () => {
    it('restores closeAt and id', () => {
      const cursor = { closeAt: new Date('2026-12-01T10:00:00.123Z'), id: auctionId('auction-1') };

      expect(decodeAuctionCursor(encodeAuctionCursor(cursor))).toEqual(cursor);
    });
  });

  describe('when the cursor is malformed', () => {
    it.each([
      ['not base64 json', '%%%'],
      ['not json', Buffer.from('nope').toString('base64url')],
      ['missing id', raw({ closeAt: '2026-12-01T10:00:00.000Z' })],
      ['missing closeAt', raw({ id: 'auction-1' })],
      ['non iso closeAt', raw({ closeAt: '2026-12-01', id: 'auction-1' })],
      ['numeric id', raw({ closeAt: '2026-12-01T10:00:00.000Z', id: 5 })],
      ['empty id', raw({ closeAt: '2026-12-01T10:00:00.000Z', id: '' })],
      ['null body', raw(null)],
    ])('throws cursor_invalid for %s', (_name, value) => {
      expect(() => decodeAuctionCursor(value)).toThrow(InvalidValueError);
      expect(() => decodeAuctionCursor(value)).toThrow('cursor_invalid');
    });
  });
});
