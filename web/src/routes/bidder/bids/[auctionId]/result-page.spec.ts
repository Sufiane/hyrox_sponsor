import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { BidderAuctionDetailJson } from '@hyrox-sponsor/shared/bidder-portal';
import { auctionDetailFixture, disputeFixture, proofFixture } from '../../../../lib/bidder-portal/portal-fixtures.ts';
import type { ApiResult } from '../../../../lib/results/api-result.ts';
import ResultPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  getAuction: vi.fn(),
  raiseDispute: vi.fn(),
  tokenStore: { get: vi.fn(), set: vi.fn(), clear: vi.fn() },
}));

vi.mock('../../../../lib/bidder/bidder-session.ts', () => ({
  createBrowserBidderSession: (): unknown => ({
    baseUrl: 'http://api',
    api: { requestRecovery: vi.fn() },
    tokenStore: mocks.tokenStore,
  }),
}));

vi.mock('../../../../lib/bidder-portal/bidder-portal-api.ts', () => ({
  createBidderPortalApi: (): unknown => ({ getAuction: mocks.getAuction }),
}));

vi.mock('../../../../lib/bidder-portal/dispute-api.ts', () => ({
  createDisputeApi: (): unknown => ({ raiseDispute: mocks.raiseDispute }),
}));

function respond(value: BidderAuctionDetailJson): void {
  mocks.getAuction.mockResolvedValue({ ok: true, value } satisfies ApiResult<BidderAuctionDetailJson>);
}

function renderPage(): void {
  render(ResultPage, { props: { data: { auctionId: 'auc_1' } } });
}

describe('bid result page', () => {
  beforeEach(() => {
    mocks.getAuction.mockReset();
    mocks.raiseDispute.mockReset();
    mocks.tokenStore.get.mockReset().mockReturnValue('a.b.c');
    mocks.tokenStore.clear.mockReset();
  });

  describe('while loading', () => {
    it('is busy', () => {
      mocks.getAuction.mockReturnValue(new Promise(() => undefined));
      renderPage();

      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    });
  });

  describe('when the bidder won and the proof is approved', () => {
    beforeEach(async () => {
      respond(auctionDetailFixture());
      renderPage();
      await screen.findByRole('heading', { name: 'Proof' });
    });

    it('shows heading, breadcrumbs, proof and the form', () => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Left pec - Sam K.');
      expect(screen.getByRole('link', { name: 'My bids' })).toHaveAttribute('href', '/bidder/bids');
      expect(screen.getByText('Proof approved')).toBeInTheDocument();
      expect(screen.getByLabelText('What went wrong?')).toBeInTheDocument();
    });

    it('requests the auction with the token', () => {
      expect(mocks.getAuction).toHaveBeenCalledWith('auc_1', 'a.b.c');
    });

    describe('when the dispute is raised', () => {
      beforeEach(async () => {
        mocks.raiseDispute.mockResolvedValue({
          ok: true,
          value: { disputeId: 'd1', auctionId: 'auc_1', status: 'OPEN' },
        });
        respond(auctionDetailFixture({ canRaiseDispute: false, dispute: disputeFixture() }));
        await userEvent.type(screen.getByLabelText('What went wrong?'), 'wrong person');
        await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));
      });

      it('posts the reason and refetches into the disputed state', async () => {
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your dispute is open'));

        expect(mocks.raiseDispute).toHaveBeenCalledWith('auc_1', 'wrong person', 'a.b.c');
        expect(screen.queryByLabelText('What went wrong?')).not.toBeInTheDocument();
      });
    });
  });

  describe('when a background refresh fails after raising', () => {
    it('keeps the page and shows an inline error', async () => {
      respond(auctionDetailFixture());
      renderPage();
      await screen.findByRole('heading', { name: 'Proof' });
      mocks.raiseDispute.mockResolvedValue({
        ok: true,
        value: { disputeId: 'd1', auctionId: 'auc_1', status: 'OPEN' },
      });
      mocks.getAuction.mockResolvedValue({ ok: false, status: 502, code: 'request_failed' });
      await userEvent.type(screen.getByLabelText('What went wrong?'), 'wrong person');
      await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));

      expect(await screen.findByText(/could not refresh/)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Proof' })).toBeInTheDocument();
      expect(screen.getByLabelText('What went wrong?')).toBeInTheDocument();
    });
  });

  describe('when the bidder was refunded without any proof', () => {
    it('says no proof was submitted and shows no dispute section', async () => {
      respond(
        auctionDetailFixture({
          standing: 'refunded',
          proof: proofFixture({ state: 'none', submittedAt: null, reviewedAt: null, mediaKind: null }),
          canRaiseDispute: false,
        }),
      );
      renderPage();

      expect(await screen.findByText('No proof submitted')).toBeInTheDocument();
      expect(screen.queryByText('Waiting for proof')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Dispute' })).not.toBeInTheDocument();
    });
  });

  describe.each(['lost', 'payment_failed', 'outbid'] as const)('when the standing is %s', (standing) => {
    it('never shows proof', async () => {
      respond(auctionDetailFixture({ standing, canRaiseDispute: false }));
      renderPage();

      await screen.findByRole('heading', { level: 1 });

      expect(screen.queryByRole('heading', { name: 'Proof' })).not.toBeInTheDocument();
    });
  });

  describe('when the bidder did not win', () => {
    it('shows only standing and bids', async () => {
      respond(auctionDetailFixture({ standing: 'outbid', proof: null, dispute: null, canRaiseDispute: false }));
      renderPage();

      expect(await screen.findByText('Outbid')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Proof' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Dispute' })).not.toBeInTheDocument();
    });
  });

  describe('when proof is still awaited', () => {
    it('shows waiting and no form', async () => {
      respond(
        auctionDetailFixture({
          proof: proofFixture({ state: 'none', submittedAt: null, reviewedAt: null, mediaKind: null }),
          canRaiseDispute: false,
        }),
      );
      renderPage();

      expect(await screen.findByText('Waiting for proof')).toBeInTheDocument();
      expect(screen.queryByLabelText('What went wrong?')).not.toBeInTheDocument();
    });
  });

  describe('when the dispute is under arbitration', () => {
    it('shows the arbitration state', async () => {
      respond(
        auctionDetailFixture({ canRaiseDispute: false, dispute: disputeFixture({ state: 'under_arbitration' }) }),
      );
      renderPage();

      expect(await screen.findByText('Under arbitration')).toBeInTheDocument();
    });
  });

  describe('when the auction is not found', () => {
    it('links back to my bids', async () => {
      mocks.getAuction.mockResolvedValue({ ok: false, status: 404, code: 'auction_not_found' });
      renderPage();

      expect(await screen.findByRole('heading', { name: 'Auction not found' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to my bids' })).toHaveAttribute('href', '/bidder/bids');
    });
  });

  describe('when the request fails', () => {
    it('shows an error and retries', async () => {
      mocks.getAuction.mockResolvedValue({ ok: false, status: 502, code: 'request_failed' });
      renderPage();

      await screen.findByRole('alert');
      respond(auctionDetailFixture());
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByRole('heading', { name: 'Proof' })).toBeInTheDocument();
    });
  });

  describe('when signed out', () => {
    it('shows the gate', async () => {
      mocks.tokenStore.get.mockReturnValue(null);
      renderPage();

      expect(await screen.findByRole('heading', { name: 'Sign in to see your bids' })).toBeInTheDocument();
    });
  });
});
