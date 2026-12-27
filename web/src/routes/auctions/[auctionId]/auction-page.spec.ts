import { render, screen } from '@testing-library/svelte';
import { detailFixture } from '../../../lib/auctions/auction-fixtures.ts';
import AuctionPage from './+page.svelte';

describe('auction detail page', () => {
  describe('when the auction is open', () => {
    beforeEach(() => {
      render(AuctionPage, { data: detailFixture() });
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

    it('shows the summary and history', () => {
      expect(screen.getByRole('heading', { name: 'Bid history' })).toBeInTheDocument();
      expect(screen.getByText('Bidder #3')).toBeInTheDocument();
    });

    it('shows breadcrumbs back to the list', () => {
      expect(screen.getByRole('link', { name: 'Auctions' })).toHaveAttribute('href', '/auctions');
    });

    it('shows no bid form yet', () => {
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
    });
  });

  describe('when the auction is scheduled', () => {
    beforeEach(() => {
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
    });

    it('counts down to the opening time', () => {
      expect(screen.getByText('Opens in')).toBeInTheDocument();
    });

    it('shows the floor and the opening banner', () => {
      expect(screen.getByText('Floor price, no bids yet')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Bidding opens 3 Jan');
    });
  });

  describe('when the auction is closed', () => {
    beforeEach(() => {
      render(AuctionPage, { data: detailFixture({ status: 'CLOSED', minNextBidCents: null }) });
    });

    it('shows the final price and no countdown', () => {
      expect(screen.getByText('Final price')).toBeInTheDocument();
      expect(screen.queryByRole('timer')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Auction closed. Final price $120.');
    });
  });
});
