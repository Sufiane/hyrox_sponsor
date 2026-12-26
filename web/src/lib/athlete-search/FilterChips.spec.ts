import { render, screen } from '@testing-library/svelte';
import FilterChips from './FilterChips.svelte';
import { DEFAULT_PARAMS, raceItem } from './test-fixtures.ts';

describe('FilterChips', () => {
  describe('with no filters', () => {
    beforeEach(() => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' } });
    });

    it('shows open auctions, 3 gender, 12 division, 3 window and 4 trust chips, none selected but Any time', () => {
      expect(screen.getAllByRole('link')).toHaveLength(23);
      expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
      expect(screen.getByRole('link', { name: 'Any time' })).toHaveAttribute('aria-current', 'true');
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

    it('builds gender and window hrefs', () => {
      expect(screen.getByRole('link', { name: 'Women' })).toHaveAttribute('href', '/athletes?q=sam&gender=women');
      expect(screen.getByRole('link', { name: 'Next 30 days' })).toHaveAttribute(
        'href',
        '/athletes?q=sam&raceWithinDays=30',
      );
    });

    it('shows four trust chips with hrefs that set the band', () => {
      expect(screen.getByRole('link', { name: 'Low trust' })).toHaveAttribute('href', '/athletes?q=sam&trustBand=low');
      expect(screen.getByRole('link', { name: 'Building trust' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Good standing' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Excellent standing' })).toHaveAttribute(
        'href',
        '/athletes?q=sam&trustBand=excellent',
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

  describe('when a trust band is active', () => {
    beforeEach(() => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, gender: 'men', trustBand: 'good' } });
    });

    it('marks it current and toggles it off', () => {
      const chip = screen.getByRole('link', { name: 'Good standing' });

      expect(chip).toHaveAttribute('aria-current', 'true');
      expect(chip).toHaveAttribute('href', '/athletes?gender=men');
    });

    it('leaves other bands unselected and switchable', () => {
      const chip = screen.getByRole('link', { name: 'Low trust' });

      expect(chip).not.toHaveAttribute('aria-current');
      expect(chip).toHaveAttribute('href', '/athletes?gender=men&trustBand=low');
    });

    it('clear filters drops the band', () => {
      expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/athletes');
    });
  });

  describe('when only a trust band is active', () => {
    it('offers clear filters', () => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, trustBand: 'low' } });

      expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/athletes');
    });
  });

  describe('when a country is active', () => {
    beforeEach(() => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, q: 'sam', country: 'ES' } });
    });

    it('shows a chip with flag code that removes only the country', () => {
      const chip = screen.getByRole('link', { name: 'Remove country filter: Spain' });

      expect(chip).toHaveTextContent('ES');
      expect(chip).toHaveAttribute('href', '/athletes?q=sam');
    });

    it('offers clear filters', () => {
      expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/athletes?q=sam');
    });
  });

  describe('when no country is active', () => {
    it('shows no country chip', () => {
      render(FilterChips, { params: DEFAULT_PARAMS });

      expect(screen.queryByRole('link', { name: /country filter/ })).toBeNull();
    });
  });

  describe('when gender and race window are active', () => {
    beforeEach(() => {
      render(FilterChips, { params: { ...DEFAULT_PARAMS, gender: 'men', raceWithinDays: 90 } });
    });

    it('marks them current', () => {
      expect(screen.getByRole('link', { name: 'Men' })).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('link', { name: 'Next 90 days' })).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('link', { name: 'Any time' })).not.toHaveAttribute('aria-current');
    });

    it('toggles gender off and Any time clears the window', () => {
      expect(screen.getByRole('link', { name: 'Men' })).toHaveAttribute('href', '/athletes?raceWithinDays=90');
      expect(screen.getByRole('link', { name: 'Any time' })).toHaveAttribute('href', '/athletes?gender=men');
    });

    it('clear filters drops both', () => {
      expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/athletes');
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
