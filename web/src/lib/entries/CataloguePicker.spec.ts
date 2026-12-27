import { render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import userEvent from '@testing-library/user-event';
import CataloguePicker from './CataloguePicker.svelte';
import type { PublicRaceListItem } from '../results/results-types.ts';

const RACE: PublicRaceListItem = {
  id: 'race-1',
  name: 'Hyrox Berlin',
  location: 'Berlin, Germany',
  date: '2026-10-10T08:00:00.000Z',
  timezone: 'Europe/Berlin',
  resultCount: 0,
  verifiedCount: 0,
};

function props(
  overrides: Partial<ComponentProps<typeof CataloguePicker>> = {},
): ComponentProps<typeof CataloguePicker> {
  return {
    races: [RACE],
    selectedId: null,
    onselect: vi.fn(),
    hasMore: false,
    onloadmore: vi.fn(),
    loading: false,
    error: null,
    onretry: vi.fn(),
    ...overrides,
  };
}

describe('CataloguePicker', () => {
  describe('when the list is empty', () => {
    it('points to the manual form', () => {
      render(CataloguePicker, props({ races: [] }));

      expect(screen.getByText('No races to pick from yet. Add yours below.')).toBeInTheDocument();
    });
  });

  describe('when the list is loading', () => {
    it('announces loading', () => {
      render(CataloguePicker, props({ races: [], loading: true }));

      expect(screen.getByRole('status')).toHaveTextContent('Loading races...');
    });
  });

  describe('when races are listed', () => {
    it('shows name, date and location in a labelled group', () => {
      render(CataloguePicker, props());

      expect(screen.getByRole('group', { name: 'Pick your race' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /Hyrox Berlin/ })).toBeInTheDocument();
      expect(screen.getByText(/10 October 2026/)).toBeInTheDocument();
      expect(screen.getByText(/Berlin, Germany/)).toBeInTheDocument();
    });
  });

  describe('when a race is selected', () => {
    it('checks it', () => {
      render(CataloguePicker, props({ selectedId: 'race-1' }));

      expect(screen.getByRole('radio', { name: /Hyrox Berlin/ })).toBeChecked();
    });

    it('reports the choice on click', async () => {
      const onselect = vi.fn();

      render(CataloguePicker, props({ onselect }));
      await userEvent.setup().click(screen.getByRole('radio', { name: /Hyrox Berlin/ }));

      expect(onselect).toHaveBeenCalledWith(RACE);
    });
  });

  describe('when more pages exist', () => {
    it('loads more on click', async () => {
      const onloadmore = vi.fn();

      render(CataloguePicker, props({ hasMore: true, onloadmore }));
      await userEvent.setup().click(screen.getByRole('button', { name: 'Load more races' }));

      expect(onloadmore).toHaveBeenCalled();
    });
  });

  describe('when loading failed', () => {
    it('shows an alert with a retry button', async () => {
      const onretry = vi.fn();

      render(CataloguePicker, props({ races: [], error: 'Could not load races.', onretry }));
      await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

      expect(screen.getByRole('alert')).toHaveTextContent('Could not load races.');
      expect(onretry).toHaveBeenCalled();
    });
  });

  describe('when no race is chosen on submit', () => {
    it('shows the invalid message', () => {
      render(CataloguePicker, props({ invalidMessage: 'Choose a race from the list or add your own.' }));

      expect(screen.getByText('Choose a race from the list or add your own.')).toBeInTheDocument();
    });
  });
});
