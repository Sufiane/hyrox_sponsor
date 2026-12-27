import type { Mock } from 'vitest';
import { detailFixture, listFixture } from './auction-fixtures.ts';
import { createPublicAuctionApi } from './public-auction-api.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createPublicAuctionApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  function api(clientIp?: string | null): ReturnType<typeof createPublicAuctionApi> {
    return createPublicAuctionApi({ baseUrl: 'http://api.test', fetchImpl, clientIp });
  }

  function requestedUrl(): string {
    return String(fetchImpl.mock.calls[0]?.[0]);
  }

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>();
  });

  describe('list', () => {
    beforeEach(() => {
      fetchImpl.mockResolvedValue(jsonResponse(listFixture()));
    });

    describe('when no params are set', () => {
      it('requests the bare path', async () => {
        await api().list({});

        expect(requestedUrl()).toBe('http://api.test/public/auctions');
      });
    });

    describe('when params are set', () => {
      it('sends only the defined ones, encoded', async () => {
        await api().list({ raceId: 'race 1', status: 'open', zone: undefined });

        expect(requestedUrl()).toBe('http://api.test/public/auctions?raceId=race+1&status=open');
      });
    });

    describe('when a client ip is given', () => {
      it('forwards it', async () => {
        await api('1.2.3.4').list({});

        expect(fetchImpl.mock.calls[0]?.[1]?.headers).toEqual({ 'X-Forwarded-For': '1.2.3.4' });
      });
    });

    describe('when the body is valid', () => {
      it('returns it', async () => {
        await expect(api().list({})).resolves.toEqual({ ok: true, value: listFixture() });
      });
    });

    describe('when an item is malformed', () => {
      it('returns request_failed', async () => {
        fetchImpl.mockResolvedValue(jsonResponse(listFixture({ items: [{ id: 'x' } as never] })));

        await expect(api().list({})).resolves.toMatchObject({ ok: false, code: 'request_failed' });
      });
    });
  });

  describe('get', () => {
    describe('when the auction exists', () => {
      it('requests the encoded id and returns the detail', async () => {
        fetchImpl.mockResolvedValue(jsonResponse(detailFixture()));

        const result = await api().get('a/b');

        expect(requestedUrl()).toBe('http://api.test/public/auctions/a%2Fb');
        expect(result).toEqual({ ok: true, value: detailFixture() });
      });
    });

    describe('when the api answers 404', () => {
      it('passes the error through', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'auction_not_found' }, 404));

        await expect(api().get('x')).resolves.toEqual({ ok: false, status: 404, code: 'auction_not_found' });
      });
    });

    describe.each([
      ['bids are missing', { ...detailFixture(), bids: undefined }],
      ['status is unknown', { ...detailFixture(), status: 'WEIRD' }],
      ['minNextBidCents is a string', { ...detailFixture(), minNextBidCents: '5' }],
    ])('when %s', (_label, body) => {
      it('returns request_failed', async () => {
        fetchImpl.mockResolvedValue(jsonResponse(body));

        await expect(api().get('x')).resolves.toMatchObject({ ok: false, code: 'request_failed' });
      });
    });
  });
});
