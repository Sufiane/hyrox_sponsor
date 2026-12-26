import { render, screen } from '@testing-library/svelte';
import ResultsList from './ResultsList.svelte';
import type { AthleteSearchData } from './athlete-search-loader.ts';
import { DEFAULT_PARAMS, athleteItem, athletePage } from './test-fixtures.ts';

function data(overrides: Partial<AthleteSearchData> = {}): AthleteSearchData {
  return { params: DEFAULT_PARAMS, status: 'ok', page: athletePage(), races: [], ...overrides };
}

describe('ResultsList', () => {
  describe('when there are results', () => {
    beforeEach(() => {
      render(ResultsList, {
        data: data({
          page: athletePage({ items: [athleteItem(), athleteItem({ id: 'ath_2', displayName: 'Lea M.' })] }),
        }),
        loading: false,
      });
    });

    it('lists a card per athlete', () => {
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });

    it('is not busy and shows no searching status', () => {
      expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'false');
      expect(screen.queryByText('Searching...')).toBeNull();
    });

    it('shows no pagination', () => {
      expect(screen.queryByRole('navigation', { name: 'Pagination' })).toBeNull();
    });
  });

  describe('when loading', () => {
    beforeEach(() => {
      render(ResultsList, { data: data(), loading: true });
    });

    it('marks the list busy and dimmed', () => {
      expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('list')).toHaveClass('opacity-60');
    });

    it('announces searching politely', () => {
      expect(screen.getByRole('status')).toHaveTextContent('Searching...');
    });
  });

  describe('when there are no items', () => {
    describe('and a query is active', () => {
      it('offers to clear the search', () => {
        render(ResultsList, {
          data: data({ params: { ...DEFAULT_PARAMS, q: 'zzz' }, page: athletePage({ items: [] }) }),
          loading: false,
        });

        expect(screen.getByText('No athletes match your search.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Clear search and filters' })).toHaveAttribute('href', '/athletes');
      });
    });

    describe('and a filter is active', () => {
      it('uses the no-match copy', () => {
        render(ResultsList, {
          data: data({ params: { ...DEFAULT_PARAMS, hasOpenAuctions: true }, page: athletePage({ items: [] }) }),
          loading: false,
        });

        expect(screen.getByText('No athletes match your search.')).toBeInTheDocument();
      });
    });

    describe('and nothing is active', () => {
      it('says no athletes are listed yet', () => {
        render(ResultsList, { data: data({ page: athletePage({ items: [] }) }), loading: false });

        expect(screen.getByText('No athletes are listed yet.')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Clear search and filters' })).toBeNull();
      });
    });
  });

  describe('when rate limited', () => {
    it('shows a warning alert', () => {
      render(ResultsList, { data: data({ status: 'rate_limited', page: null }), loading: false });

      expect(screen.getByRole('alert')).toHaveTextContent('Too many searches. Try again in a minute.');
    });
  });

  describe('when the search is invalid', () => {
    it('offers a reset link', () => {
      render(ResultsList, { data: data({ status: 'invalid', page: null }), loading: false });

      expect(screen.getByRole('alert')).toHaveTextContent('That search could not be understood.');
      expect(screen.getByRole('link', { name: 'Reset search' })).toHaveAttribute('href', '/athletes');
    });
  });

  describe('when unavailable', () => {
    it('offers a retry link to the current search', () => {
      render(ResultsList, {
        data: data({ status: 'unavailable', page: null, params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'c1' } }),
        loading: false,
      });

      expect(screen.getByRole('alert')).toHaveTextContent('Search is unavailable right now.');
      expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/athletes?q=sam&cursor=c1');
    });
  });

  describe('when there is a next page', () => {
    it('links to it and not back', () => {
      render(ResultsList, {
        data: data({ params: { ...DEFAULT_PARAMS, q: 'sam' }, page: athletePage({ nextCursor: 'n1' }) }),
        loading: false,
      });

      expect(screen.getByRole('link', { name: 'Next athletes' })).toHaveAttribute('href', '/athletes?q=sam&cursor=n1');
      expect(screen.queryByRole('link', { name: 'Back to first page' })).toBeNull();
    });
  });

  describe('when on a later page', () => {
    it('links back to the first page', () => {
      render(ResultsList, {
        data: data({ params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'n1' }, page: athletePage() }),
        loading: false,
      });

      expect(screen.getByRole('link', { name: 'Back to first page' })).toHaveAttribute('href', '/athletes?q=sam');
      expect(screen.queryByRole('link', { name: 'Next athletes' })).toBeNull();
    });
  });
});
