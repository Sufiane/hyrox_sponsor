import { render, screen } from '@testing-library/svelte';
import AuctionFilters from './AuctionFilters.svelte';

describe('AuctionFilters', () => {
  describe('when no filter is set', () => {
    beforeEach(() => {
      render(AuctionFilters, { params: {} });
    });

    it('marks the default status chip as current', () => {
      expect(screen.getByRole('link', { name: 'Open and upcoming' })).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('link', { name: 'Open' })).not.toHaveAttribute('aria-current');
    });

    it('links each status chip to its url', () => {
      expect(screen.getByRole('link', { name: 'Upcoming' })).toHaveAttribute('href', '/auctions?status=scheduled');
      expect(screen.getByRole('link', { name: 'Open and upcoming' })).toHaveAttribute('href', '/auctions');
    });

    it('offers a zone select inside a plain get form', () => {
      expect(screen.getByRole('combobox', { name: 'Body zone' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Apply' }).closest('form')).toHaveAttribute('method', 'get');
    });

    it('offers no clear link', () => {
      expect(screen.queryByRole('link', { name: /Clear/ })).not.toBeInTheDocument();
    });
  });

  describe('when a race and status are set', () => {
    beforeEach(() => {
      render(AuctionFilters, { params: { raceId: 'r1', status: 'open', cursor: 'abc' } });
    });

    it('keeps the race when switching status and drops the cursor', () => {
      expect(screen.getByRole('link', { name: 'Closed' })).toHaveAttribute('href', '/auctions?raceId=r1&status=closed');
    });

    it('carries race and status through the zone form', () => {
      const form = screen.getByRole('button', { name: 'Apply' }).closest('form');

      expect(form?.querySelector('input[name="raceId"]')).toHaveValue('r1');
      expect(form?.querySelector('input[name="status"]')).toHaveValue('open');
    });

    it('offers to clear the race filter', () => {
      expect(screen.getByRole('link', { name: 'Clear race and athlete filter' })).toHaveAttribute(
        'href',
        '/auctions?status=open',
      );
    });
  });
});
