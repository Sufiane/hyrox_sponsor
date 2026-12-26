import { render, screen } from '@testing-library/svelte';
import FilterChips from './FilterChips.svelte';
import { DEFAULT_PARAMS, raceItem } from './test-fixtures.ts';

describe('FilterChips', () => {
  describe('with no filters', () => {
    beforeEach(() => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' } });
    });

    it('shows the open auctions chip and 12 division chips, none selected', () => {
      expect(screen.getAllByRole('link')).toHaveLength(13);
      expect(document.querySelector('[aria-current]')).toBeNull();
    });

    it('builds chip hrefs that keep q and drop the cursor', () => {
      expect(screen.getByRole('link', { name: 'Open auctions' })).toHaveAttribute(
        'href',
        '/athletes?q=sam&hasOpenAuctions=1',
      );
      expect(screen.getByRole('link', { name: 'Relay Mixed' })).toHaveAttribute(
        'href',
        '/athletes?q=sam&division=RELAY_MIXED',
      );
    });

    it('shows no clear link and no race chip', () => {
      expect(screen.queryByRole('link', { name: 'Clear filters' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Remove race filter' })).toBeNull();
    });
  });

  describe('when a division and open auctions are active', () => {
    beforeEach(() => {
      render(FilterChips, {
        params: { ...DEFAULT_PARAMS, q: 'sam', division: 'RELAY_MIXED', hasOpenAuctions: true },
      });
    });

    it('marks them current', () => {
      expect(screen.getByRole('link', { name: 'Relay Mixed' })).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('link', { name: 'Open auctions' })).toHaveAttribute('aria-current', 'true');
    });

    it('makes selected chips toggle their param off', () => {
      expect(screen.getByRole('link', { name: 'Relay Mixed' })).toHaveAttribute(
        'href',
        '/athletes?q=sam&hasOpenAuctions=1',
      );
    });

    it('offers clear filters that keeps q', () => {
      expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/athletes?q=sam');
    });
  });

  describe('when a race filter is present', () => {
    it('shows a removable race chip', () => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, raceId: 'r1' } });

      expect(screen.getByRole('link', { name: 'Remove race filter' })).toHaveAttribute('href', '/athletes');
      expect(screen.getByRole('link', { name: 'Remove race filter' })).toHaveTextContent('Race filter');
    });
  });

  describe('when the filtered race is known', () => {
    it('names the chip after the race', () => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, raceId: 'r1' }, races: [raceItem()] });

      expect(screen.getByRole('link', { name: 'Remove race filter' })).toHaveTextContent('Hyrox Berlin');
    });
  });
});
