import { render, screen } from '@testing-library/svelte';
import AuctionResultSummary from './AuctionResultSummary.svelte';
import { auctionDetailFixture } from './portal-fixtures.ts';

describe('AuctionResultSummary', () => {
  describe('when the bidder won', () => {
    beforeEach(() => {
      render(AuctionResultSummary, { props: { detail: auctionDetailFixture() } });
    });

    it('shows the standing badge and price', () => {
      expect(screen.getByText('Won')).toBeInTheDocument();
      expect(screen.getByText(/Current price \$150/)).toBeInTheDocument();
    });

    it('lists my bids newest first', () => {
      const items = screen.getAllByRole('listitem');

      expect(items[0]).toHaveTextContent('$150');
      expect(items[1]).toHaveTextContent('$120');
    });

    it('links to the public auction', () => {
      expect(screen.getByRole('link', { name: 'View public auction page' })).toHaveAttribute('href', '/auctions/auc_1');
    });
  });

  describe('when there is no current price', () => {
    it('says so', () => {
      render(AuctionResultSummary, { props: { detail: auctionDetailFixture({ currentBidCents: null, myBids: [] }) } });

      expect(screen.getByText(/No current price/)).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Your bids' })).not.toBeInTheDocument();
    });
  });
});
