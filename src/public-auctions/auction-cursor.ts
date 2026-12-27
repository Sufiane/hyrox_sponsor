import { InvalidValueError } from '../common/domain-error';
import { auctionId, type AuctionId } from '../common/ids';

export type AuctionCursor = { closeAt: Date; id: AuctionId };

type RawCursor = { closeAt?: unknown; id?: unknown };

export function encodeAuctionCursor(cursor: AuctionCursor): string {
  return Buffer.from(JSON.stringify({ closeAt: cursor.closeAt.toISOString(), id: cursor.id })).toString('base64url');
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

export function decodeAuctionCursor(raw: string): AuctionCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as RawCursor;

    if (!isIsoDate(parsed.closeAt) || typeof parsed.id !== 'string') {
      throw new InvalidValueError('cursor_invalid');
    }

    return { closeAt: new Date(parsed.closeAt), id: auctionId(parsed.id) };
  } catch {
    throw new InvalidValueError('cursor_invalid');
  }
}
