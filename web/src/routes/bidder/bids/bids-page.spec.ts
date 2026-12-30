import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { BidderTokenStore } from '../../../lib/bidder/bidder-token-store.ts';
import { bidItemFixture, bidListFixture } from '../../../lib/bidder-portal/portal-fixtures.ts';
import type { BidderBidListJson } from '@hyrox-sponsor/shared/bidder-portal';
import type { ApiResult } from '../../../lib/results/api-result.ts';
import BidsPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  listBids: vi.fn(),
  requestRecovery: vi.fn(),
  tokenStore: { get: vi.fn(), set: vi.fn(), clear: vi.fn() },
}));

vi.mock('../../../lib/bidder/bidder-session.ts', () => ({
  createBrowserBidderSession: (): unknown => ({
    baseUrl: 'http://api',
    api: { requestRecovery: mocks.requestRecovery },
    tokenStore: mocks.tokenStore satisfies BidderTokenStore,
  }),
}));

vi.mock('../../../lib/bidder-portal/bidder-portal-api.ts', () => ({
  createBidderPortalApi: (): unknown => ({ listBids: mocks.listBids }),
}));

function respond(result: ApiResult<BidderBidListJson>): void {
  mocks.listBids.mockResolvedValue(result);
}

describe('my bids page', () => {
  beforeEach(() => {
    mocks.listBids.mockReset();
    mocks.tokenStore.get.mockReset().mockReturnValue('a.b.c');
    mocks.tokenStore.clear.mockReset();
  });

  describe('while loading', () => {
    it('is busy', () => {
      mocks.listBids.mockReturnValue(new Promise(() => undefined));
      render(BidsPage);

      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: 'My bids' })).toBeInTheDocument();
    });
  });

  describe('when there are bids', () => {
    beforeEach(async () => {
      respond({
        ok: true,
        value: bidListFixture({
          items: [bidItemFixture(), bidItemFixture({ auctionId: 'auc_2', standing: 'outbid' })],
        }),
      });
      render(BidsPage);
      await screen.findAllByRole('link', { name: /Left pec/ });
    });

    it('lists a link per auction', () => {
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      expect(screen.getAllByRole('link', { name: /Left pec/ })[1]).toHaveAttribute('href', '/bidder/bids/auc_2');
    });

    it('sends the stored token', () => {
      expect(mocks.listBids).toHaveBeenCalledWith('a.b.c');
    });

    it('refetches on refresh', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));

      expect(mocks.listBids).toHaveBeenCalledTimes(2);
    });

    it('sets no-referrer and no-index', () => {
      expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
      expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    });
  });

  describe('when the list is truncated', () => {
    it('shows a notice', async () => {
      respond({ ok: true, value: bidListFixture({ truncated: true }) });
      render(BidsPage);

      expect(await screen.findByText('Showing your 100 most recent auctions.')).toBeInTheDocument();
    });
  });

  describe('when there are no bids', () => {
    it('shows the empty state with a link to auctions', async () => {
      respond({ ok: true, value: bidListFixture({ items: [] }) });
      render(BidsPage);

      expect(await screen.findByRole('heading', { name: 'No bids yet' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Browse auctions' })).toHaveAttribute('href', '/auctions');
    });
  });

  describe('when the request fails', () => {
    it('shows the error and retries', async () => {
      respond({ ok: false, status: 502, code: 'request_failed' });
      render(BidsPage);

      expect(await screen.findByRole('alert')).toHaveTextContent('could not reach the server');

      respond({ ok: true, value: bidListFixture() });
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findAllByRole('link', { name: /Left pec/ })).toHaveLength(1);
    });
  });

  describe('when there is no token', () => {
    it('shows the sign in gate without fetching', async () => {
      mocks.tokenStore.get.mockReturnValue(null);
      render(BidsPage);

      expect(await screen.findByRole('heading', { name: 'Sign in to see your bids' })).toBeInTheDocument();
      expect(mocks.listBids).not.toHaveBeenCalled();
    });
  });

  describe('when the server rejects the token', () => {
    it('clears it and shows the expired gate', async () => {
      respond({ ok: false, status: 401, code: 'bidder_token_required' });
      render(BidsPage);

      expect(await screen.findByRole('heading', { name: 'Your session expired' })).toBeInTheDocument();
      expect(mocks.tokenStore.clear).toHaveBeenCalled();
    });
  });
});
