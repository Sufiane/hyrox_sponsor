import { render, screen } from '@testing-library/svelte';
import type { AthleteSearchData } from '../../lib/athlete-search/athlete-search-loader.ts';
import { DEFAULT_PARAMS, athletePage, raceItem } from '../../lib/athlete-search/test-fixtures.ts';
import AthletesPage from './+page.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({
  navigating: { to: null },
  page: { url: new URL('https://hyrox.example/athletes?q=sam') },
}));

function data(overrides: Partial<AthleteSearchData> = {}): AthleteSearchData {
  return { params: DEFAULT_PARAMS, status: 'ok', page: athletePage(), races: [], ...overrides };
}

describe('athletes search page', () => {
  describe('when results load', () => {
    beforeEach(() => {
      render(AthletesPage, { data: data() });
    });

    it('sets the title and a query-free canonical and stays indexable', () => {
      expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
      expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
        'href',
        'https://hyrox.example/athletes',
      );
      expect(document.title).toBe('Find athletes | Hyrox Sponsor');
    });

    it('has one h1', () => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    });

    it('has a GET search form with a q input and filter chips', () => {
      expect(screen.getByRole('search')).toHaveAttribute('method', 'GET');
      expect(screen.getByLabelText('Search athletes by name')).toHaveAttribute('name', 'q');
      expect(screen.getByRole('navigation', { name: 'Filters' })).toBeInTheDocument();
    });

    it('lists the athletes', () => {
      expect(screen.getByRole('link', { name: /Sam K\./ })).toHaveAttribute('href', '/athletes/ath_1');
    });
  });

  describe('when races are loaded', () => {
    it('shows the race picker', () => {
      render(AthletesPage, { data: data({ races: [raceItem()] }) });

      expect(screen.getByLabelText('Race')).toBeInTheDocument();
    });
  });

  describe('when no races are loaded', () => {
    it('hides the race picker but still lists athletes', () => {
      render(AthletesPage, { data: data() });

      expect(screen.queryByLabelText('Race')).toBeNull();
      expect(screen.getByRole('link', { name: /Sam K\./ })).toBeInTheDocument();
    });
  });

  describe('when the search is unavailable', () => {
    it('shows the banner while the search box stays on screen', () => {
      render(AthletesPage, { data: data({ status: 'unavailable', page: null }) });

      expect(screen.getByRole('alert')).toHaveTextContent('Search is unavailable right now.');
      expect(screen.getByRole('search')).toBeInTheDocument();
    });
  });
});
