import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import SearchBox from './SearchBox.svelte';
import { DEFAULT_PARAMS, raceItem } from './test-fixtures.ts';

const { goto } = vi.hoisted(() => ({ goto: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto }));

describe('SearchBox', () => {
  beforeEach(() => {
    goto.mockReset();
  });

  describe('markup', () => {
    it('is a GET search form with a labelled q input prefilled from params', () => {
      render(SearchBox, { params: { ...DEFAULT_PARAMS, q: 'sam' } });

      const form = screen.getByRole('search');
      const input = screen.getByLabelText('Search athletes by name');

      expect(form).toHaveAttribute('method', 'GET');
      expect(form).toHaveAttribute('action', '/athletes');
      expect(input).toHaveAttribute('name', 'q');
      expect(input).toHaveAttribute('maxlength', '50');
      expect(input).toHaveValue('sam');
    });

    it('carries active filters as hidden inputs', () => {
      render(SearchBox, {
        params: {
          ...DEFAULT_PARAMS,
          division: 'RELAY_MEN',
          raceId: 'r1',
          hasOpenAuctions: true,
          gender: 'men',
          raceWithinDays: 30,
          order: 'desc',
        },
      });

      const names = Array.from(document.querySelectorAll('input[type="hidden"]')).map(
        (input) => `${input.getAttribute('name')}=${input.getAttribute('value')}`,
      );

      expect(names).toEqual([
        'division=RELAY_MEN',
        'raceId=r1',
        'hasOpenAuctions=1',
        'gender=men',
        'raceWithinDays=30',
        'order=desc',
      ]);
    });
  });

  describe('when races are available', () => {
    it('replaces the hidden race input with the picker', () => {
      render(SearchBox, { params: { ...DEFAULT_PARAMS, raceId: 'r1' }, races: [raceItem()] });

      expect(document.querySelector('input[type="hidden"][name="raceId"]')).toBeNull();
      expect(screen.getByLabelText('Race')).toHaveValue('r1');
    });

    it('navigates with the chosen race, dropping the cursor', async () => {
      render(SearchBox, { params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' }, races: [raceItem()] });

      await userEvent.selectOptions(screen.getByLabelText('Race'), 'r1');

      expect(goto).toHaveBeenCalledWith('/athletes?q=sam&raceId=r1', { replace: true, reset: false });
    });
  });

  describe('when typing', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('navigates once after the debounce, keeping focus and scroll via reset false', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

      render(SearchBox, { params: { ...DEFAULT_PARAMS, hasOpenAuctions: true } });
      await user.type(screen.getByLabelText('Search athletes by name'), 'sam');

      expect(goto).not.toHaveBeenCalled();

      vi.advanceTimersByTime(350);

      expect(goto).toHaveBeenCalledExactlyOnceWith('/athletes?q=sam&hasOpenAuctions=1', {
        replace: true,
        reset: false,
      });
    });

    it('never navigates if unmounted before the delay', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { unmount } = render(SearchBox, { params: DEFAULT_PARAMS });

      await user.type(screen.getByLabelText('Search athletes by name'), 'sam');
      unmount();
      vi.advanceTimersByTime(1000);

      expect(goto).not.toHaveBeenCalled();
    });
  });

  describe('when the sort changes', () => {
    it('navigates immediately with the new sort', async () => {
      render(SearchBox, { params: { ...DEFAULT_PARAMS, q: 'sam' } });

      await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'sponsored');

      expect(goto).toHaveBeenCalledWith('/athletes?q=sam&sort=sponsored', expect.objectContaining({ reset: false }));
    });
  });

  describe('sort options', () => {
    it('offers Soonest race', () => {
      render(SearchBox, { params: DEFAULT_PARAMS });

      expect(screen.getByRole('option', { name: 'Soonest race' })).toHaveValue('soonest');
    });
  });

  describe('order toggle', () => {
    describe('when the order is ascending', () => {
      it('links to descending and drops the cursor', () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' } });

        expect(screen.getByRole('link', { name: 'Ascending order, switch to descending' })).toHaveAttribute(
          'href',
          '/athletes?q=sam&order=desc',
        );
      });
    });

    describe('when sort is sponsored with its default descending order', () => {
      it('links to ascending', () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, sort: 'sponsored', order: 'desc' } });

        expect(screen.getByRole('link', { name: 'Descending order, switch to ascending' })).toHaveAttribute(
          'href',
          '/athletes?sort=sponsored&order=asc',
        );
      });
    });
  });
});
