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
          trustBand: 'good',
          dir: 'desc',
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
        'trustBand=good',
        'dir=desc',
      ]);
    });
  });

  describe('when no trust band is active', () => {
    it('omits the hidden trustBand input', () => {
      render(SearchBox, { params: DEFAULT_PARAMS });

      expect(document.querySelector('input[name="trustBand"]')).toBeNull();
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

  describe('country select', () => {
    it('lists Any country first and every country', () => {
      render(SearchBox, { params: DEFAULT_PARAMS });

      const options = screen.getByLabelText('Country').querySelectorAll('option');

      expect(options[0]).toHaveTextContent('Any country');
      expect(options[0]).toHaveValue('');
      expect(options.length).toBeGreaterThan(200);
    });

    it('reflects params.country', () => {
      render(SearchBox, { params: { ...DEFAULT_PARAMS, country: 'ES' } });

      expect(screen.getByLabelText('Country')).toHaveValue('ES');
    });

    it('submits with the form so the filter survives a text search', () => {
      render(SearchBox, { params: { ...DEFAULT_PARAMS, country: 'ES' } });

      expect(screen.getByLabelText('Country')).toHaveAttribute('name', 'country');
    });

    describe('when a country is picked', () => {
      it('navigates with the country and drops the cursor', async () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' } });

        await userEvent.selectOptions(screen.getByLabelText('Country'), 'FR');

        expect(goto).toHaveBeenCalledWith('/athletes?q=sam&country=FR', expect.objectContaining({ reset: false }));
      });
    });

    describe('when Any country is picked', () => {
      it('navigates without the country', async () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, country: 'ES' } });

        await userEvent.selectOptions(screen.getByLabelText('Country'), '');

        expect(goto).toHaveBeenCalledWith('/athletes', expect.objectContaining({ reset: false }));
      });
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

    it('offers Trust score', () => {
      render(SearchBox, { params: DEFAULT_PARAMS });

      expect(screen.getByRole('option', { name: 'Trust score' })).toHaveValue('trust');
    });

    describe('when no race is selected', () => {
      beforeEach(() => {
        render(SearchBox, { params: DEFAULT_PARAMS, races: [raceItem()] });
      });

      it('disables Race finish position', () => {
        expect(screen.getByRole('option', { name: 'Race finish position' })).toBeDisabled();
      });

      it('explains why via aria-describedby', () => {
        const select = screen.getByLabelText('Sort by');
        const hint = document.getElementById(select.getAttribute('aria-describedby') ?? '');

        expect(hint).toHaveTextContent('Pick a race first');
      });
    });

    describe('when a race is selected', () => {
      beforeEach(() => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, raceId: 'r1' }, races: [raceItem()] });
      });

      it('enables Race finish position', () => {
        expect(screen.getByRole('option', { name: 'Race finish position' })).toBeEnabled();
      });

      it('shows no hint', () => {
        expect(screen.getByLabelText('Sort by')).not.toHaveAttribute('aria-describedby');
      });
    });
  });

  describe('when the race is cleared while sorting by finish', () => {
    it('navigates with the default sort', async () => {
      render(SearchBox, {
        params: { ...DEFAULT_PARAMS, raceId: 'r1', sort: 'finish' },
        races: [raceItem()],
      });

      await userEvent.selectOptions(screen.getByLabelText('Race'), '');

      expect(goto).toHaveBeenCalledWith('/athletes', expect.objectContaining({ reset: false }));
    });
  });

  describe('direction toggle', () => {
    describe('when sorting by name ascending', () => {
      it('links to descending and drops the cursor', () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' } });

        expect(screen.getByRole('link', { name: 'A to Z, switch to Z to A' })).toHaveAttribute(
          'href',
          '/athletes?q=sam&dir=desc',
        );
      });
    });

    describe('when sort is sponsored with its default descending direction', () => {
      it('links to ascending', () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, sort: 'sponsored', dir: 'desc' } });

        expect(screen.getByRole('link', { name: 'Most first, switch to Least first' })).toHaveAttribute(
          'href',
          '/athletes?sort=sponsored&dir=asc',
        );
      });
    });

    describe.each([
      ['soonest', 'asc', 'Soonest first, switch to Latest first'],
      ['trust', 'desc', 'Highest first, switch to Lowest first'],
      ['finish', 'asc', 'Best first, switch to Worst first'],
      ['finish', 'desc', 'Worst first, switch to Best first'],
    ] as const)('when sorting by %s %s', (sort, dir, label) => {
      it('labels the toggle for that sort', () => {
        render(SearchBox, { params: { ...DEFAULT_PARAMS, raceId: 'r1', sort, dir } });

        expect(screen.getByRole('link', { name: label })).toBeInTheDocument();
      });
    });
  });
});
