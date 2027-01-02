import { render, screen } from '@testing-library/svelte';
import { listFixture, summaryFixture } from '../../lib/auctions/auction-fixtures.ts';
import type { AuctionListData } from '../../lib/auctions/auction-list-loader.ts';
import AuctionsPage from './+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('https://hyrox.example/auctions?status=open') } }));

function data(overrides: Partial<AuctionListData> = {}): AuctionListData {
  return { params: {}, status: 'ok', page: listFixture(), ...overrides };
}

describe('auctions list page', () => {
  describe('when auctions are returned', () => {
    beforeEach(() => {
      render(AuctionsPage, {
        data: data({ page: listFixture({ items: [summaryFixture(), summaryFixture({ id: 'auc_2' })] }) }),
      });
    });

    it('shows one heading and a card per auction', () => {
      expect(screen.getByRole('heading', { level: 1, name: 'Auctions' })).toBeInTheDocument();
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('is indexable with a query-free canonical', () => {
      expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
      expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
        'href',
        'https://hyrox.example/auctions',
      );
    });

    it('shows no load more link', () => {
      expect(screen.queryByRole('link', { name: 'Load more' })).not.toBeInTheDocument();
    });
  });

  describe('when there is a next page', () => {
    it('links load more with the cursor', () => {
      render(AuctionsPage, { data: data({ page: listFixture({ nextCursor: 'next1' }) }) });

      expect(screen.getByRole('link', { name: 'Load more' })).toHaveAttribute('href', '/auctions?cursor=next1');
    });
  });

  describe('when on a later page', () => {
    it('links back to the first page', () => {
      render(AuctionsPage, { data: data({ params: { cursor: 'c', status: 'open' } }) });

      expect(screen.getByRole('link', { name: 'Back to first page' })).toHaveAttribute('href', '/auctions?status=open');
    });
  });

  describe('when no auction matches', () => {
    it('shows the empty state', () => {
      render(AuctionsPage, { data: data({ page: listFixture({ items: [] }) }) });

      expect(screen.getByRole('status')).toHaveTextContent('No auctions match');
    });
  });

  describe('when the api is rate limited', () => {
    it('shows an alert', () => {
      render(AuctionsPage, { data: data({ status: 'rate_limited', page: null }) });

      expect(screen.getByRole('alert')).toHaveTextContent('Too many requests');
    });
  });

  describe('when the filters are invalid', () => {
    it('offers a reset link', () => {
      render(AuctionsPage, { data: data({ status: 'invalid', page: null }) });

      expect(screen.getByRole('link', { name: 'Reset filters' })).toHaveAttribute('href', '/auctions');
    });
  });

  describe('when the api is unavailable', () => {
    it('shows an alert with a retry link', () => {
      render(AuctionsPage, { data: data({ status: 'unavailable', page: null, params: { status: 'open' } }) });

      expect(screen.getByRole('alert')).toHaveTextContent('unavailable');
      expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/auctions?status=open');
    });
  });
});
