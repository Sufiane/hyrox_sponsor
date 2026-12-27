import { render, screen } from '@testing-library/svelte';
import type { PublicAuctionDetailJson } from '@hyrox-sponsor/shared/public-auction';
import { bidFixture, detailFixture } from '../../../lib/auctions/auction-fixtures.ts';
import type { PublicAuctionApi } from '../../../lib/auctions/public-auction-api.ts';
import type { ApiResult } from '../../../lib/results/api-result.ts';
import AuctionPage from './+page.svelte';

const getMock = vi.hoisted(() => vi.fn());

vi.mock('../../../lib/auctions/public-auction-api.browser.ts', () => ({
  browserPublicAuctionApi: (): Pick<PublicAuctionApi, 'get'> => ({ get: getMock }),
}));

const CLIENT_NOW = '2999-01-01T12:00:00.000Z';

function nowDetail(overrides: Partial<PublicAuctionDetailJson> = {}): ApiResult<PublicAuctionDetailJson> {
  return { ok: true, value: detailFixture({ serverNow: new Date(Date.now()).toISOString(), ...overrides }) };
}

async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('auction detail page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(CLIENT_NOW));
    getMock.mockReset();
    getMock.mockImplementation(async () => nowDetail());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when the auction is open', () => {
    beforeEach(async () => {
      render(AuctionPage, { data: detailFixture() });
      await flush();
    });

    it('shows one h1 with zone and athlete', () => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Left pec - Sam K.');
    });

    it('sets the title and asks search engines not to index', () => {
      expect(document.title).toBe('Left pec - Sam K. | Auction');
      expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    });

    it('counts down to the close time', () => {
      expect(screen.getByText('Closes in')).toBeInTheDocument();
      expect(screen.getByText('1d 00h')).toBeInTheDocument();
    });

    it('shows the summary, history and breadcrumbs', () => {
      expect(screen.getByRole('heading', { name: 'Bid history' })).toBeInTheDocument();
      expect(screen.getByText('Bidder #3')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Auctions' })).toHaveAttribute('href', '/auctions');
    });

    it('polls immediately on mount', () => {
      expect(getMock).toHaveBeenCalledWith('auc_1');
    });
  });

  describe('when the auction is scheduled', () => {
    beforeEach(async () => {
      getMock.mockImplementation(async () => nowDetail({ status: 'SCHEDULED', openAt: '2999-01-03T12:00:00.000Z' }));
      render(AuctionPage, {
        data: detailFixture({
          status: 'SCHEDULED',
          currentBidCents: null,
          bidCount: 0,
          minNextBidCents: null,
          bids: [],
          openAt: '2999-01-03T12:00:00.000Z',
        }),
      });
      await flush();
    });

    it('counts down to the opening time', () => {
      expect(screen.getByText('Opens in')).toBeInTheDocument();
    });

    it('shows the opening banner', () => {
      expect(screen.getAllByRole('status')[0]).toHaveTextContent('Bidding opens 3 Jan, 13:00 CET.');
    });
  });

  describe('when the auction is closed', () => {
    beforeEach(async () => {
      getMock.mockImplementation(async () => nowDetail({ status: 'CLOSED', minNextBidCents: null }));
      render(AuctionPage, { data: detailFixture({ status: 'CLOSED', minNextBidCents: null }) });
      await flush();
    });

    it('shows the final price and no countdown', () => {
      expect(screen.getByText('Final price')).toBeInTheDocument();
      expect(screen.queryByRole('timer')).not.toBeInTheDocument();
      expect(screen.getAllByRole('status')[0]).toHaveTextContent('Auction closed. Final price $120.');
    });

    it('stops polling after the final fetch', async () => {
      await flush(60_000);

      expect(getMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('when a poll brings a new high bid', () => {
    beforeEach(async () => {
      render(AuctionPage, { data: detailFixture() });
      await flush();
      getMock.mockImplementation(async () =>
        nowDetail({
          currentBidCents: 13_000,
          bidCount: 4,
          minNextBidCents: 13_650,
          bids: [
            bidFixture({ amountCents: 13_000, bidderLabel: 'Bidder #4' }),
            bidFixture({ amountCents: 12_000, bidderLabel: 'Bidder #3', leading: false }),
          ],
        }),
      );
      await flush(5000);
    });

    it('updates the high bid, minimum and history', () => {
      expect(screen.getAllByText('$130').length).toBeGreaterThan(0);
      expect(screen.getByText('$136.50')).toBeInTheDocument();
      expect(screen.getByText('Bidder #4')).toBeInTheDocument();
    });
  });

  describe('when the poll shows the client clock is behind the server', () => {
    it('recalculates the countdown from the new offset', async () => {
      getMock.mockImplementation(async () => nowDetail({ serverNow: '2999-01-01T12:10:00.000Z' }));
      render(AuctionPage, { data: detailFixture() });
      await flush();

      expect(screen.getByText('23h 50m')).toBeInTheDocument();
    });
  });

  describe('when the close time passes but the server still says OPEN', () => {
    beforeEach(async () => {
      getMock.mockImplementation(async () => nowDetail({ closeAt: '2999-01-01T12:00:10.000Z' }));
      render(AuctionPage, { data: detailFixture({ closeAt: '2999-01-01T12:00:10.000Z' }) });
      await flush(11_000);
    });

    it('shows the closing phase', () => {
      expect(screen.getAllByRole('status')[0]).toHaveTextContent('Closing. Waiting for the final result.');
    });

    describe('when the server then reports CLOSED', () => {
      beforeEach(async () => {
        getMock.mockImplementation(async () => nowDetail({ status: 'CLOSED', closeAt: '2999-01-01T12:00:10.000Z' }));
        await flush(2000);
      });

      it('shows the closed state', () => {
        expect(screen.getAllByRole('status')[0]).toHaveTextContent('Auction closed. Final price $120.');
      });
    });
  });

  describe('when the poll fails', () => {
    beforeEach(async () => {
      render(AuctionPage, { data: detailFixture() });
      await flush();
      getMock.mockResolvedValue({ ok: false, status: 502, code: 'request_failed' });
      await flush(5000);
    });

    it('shows the reconnecting notice and keeps the last data', () => {
      expect(screen.getByText('Reconnecting. Showing the last known state.')).toBeInTheDocument();
      expect(screen.getByText('Bidder #3')).toBeInTheDocument();
    });

    it('clears the notice when a poll succeeds again', async () => {
      getMock.mockImplementation(async () => nowDetail());
      await flush(5000);

      expect(screen.queryByText('Reconnecting. Showing the last known state.')).not.toBeInTheDocument();
    });
  });

  describe('when the poll answers 404', () => {
    beforeEach(async () => {
      getMock.mockResolvedValue({ ok: false, status: 404, code: 'auction_not_found' });
      render(AuctionPage, { data: detailFixture() });
      await flush();
    });

    it('says the auction is no longer available and stops polling', async () => {
      expect(screen.getByRole('alert')).toHaveTextContent('This auction is no longer available.');

      await flush(60_000);

      expect(getMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the close time changes between polls', () => {
    it('announces the update', async () => {
      render(AuctionPage, { data: detailFixture() });
      await flush();
      getMock.mockImplementation(async () => nowDetail({ closeAt: '2999-01-02T12:05:00.000Z' }));
      await flush(5000);

      expect(screen.getByText('Closing time updated')).toBeInTheDocument();
    });
  });

  describe('when unmounted', () => {
    it('stops polling', async () => {
      const view = render(AuctionPage, { data: detailFixture() });
      await flush();
      view.unmount();
      await flush(60_000);

      expect(getMock).toHaveBeenCalledTimes(1);
    });
  });
});
