import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffBibQueue from './StaffBibQueue.svelte';
import type { StaffBibItem } from './staff-bib-types.ts';

const NOW = new Date('2026-12-05T12:00:00.000Z');

function item(overrides: Partial<StaffBibItem> = {}): StaffBibItem {
  return {
    raceEntryId: 'e1',
    athleteId: 'athlete-1',
    athleteName: 'Adaeze Obi',
    raceId: 'race-1',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    division: 'SINGLE_OPEN_MEN',
    bibNumber: '1234',
    documentKey: 'bib-docs/e1.jpg',
    submittedAt: '2026-12-05T09:00:00.000Z',
    ...overrides,
  };
}

const TWO = [
  item(),
  item({
    raceEntryId: 'e2',
    athleteName: 'Jonas Weber',
    raceName: 'Hyrox Berlin',
    division: 'SINGLE_PRO_MEN',
    bibNumber: null,
  }),
];

describe('StaffBibQueue', () => {
  describe('when there are no items', () => {
    it('shows the empty state', () => {
      render(StaffBibQueue, { items: [], pendingTotal: 0, selectedId: null, onSelect: vi.fn(), now: NOW });

      expect(screen.getByText('No bib numbers awaiting review.')).toBeInTheDocument();
    });
  });

  describe('when items are present', () => {
    beforeEach(() =>
      render(StaffBibQueue, { items: TWO, pendingTotal: 5, selectedId: null, onSelect: vi.fn(), now: NOW }),
    );

    it('labels every number on a row', () => {
      const row = screen.getByRole('button', { name: /Adaeze Obi/ });

      expect(within(row).getByText('Bib number')).toBeInTheDocument();
      expect(within(row).getByText('1234')).toBeInTheDocument();
      expect(within(row).getByText('Division')).toBeInTheDocument();
      expect(within(row).getByText('Singles Open Men')).toBeInTheDocument();
      expect(within(row).getByText('Waiting')).toBeInTheDocument();
      expect(within(row).getByText('3h')).toBeInTheDocument();
    });

    it('shows None for a missing bib number', () => {
      const row = screen.getByRole('button', { name: /Jonas Weber/ });

      expect(within(row).getByText('None')).toBeInTheDocument();
    });

    it('shows the count against the pending total', () => {
      expect(screen.getByText('Showing 2 of 5 awaiting review')).toBeInTheDocument();
    });
  });

  describe('when a row is clicked', () => {
    it('selects it', async () => {
      const onSelect = vi.fn();

      render(StaffBibQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect, now: NOW });
      await userEvent.click(screen.getByRole('button', { name: /Jonas Weber/ }));

      expect(onSelect).toHaveBeenCalledWith('e2');
    });
  });

  describe('when a row is selected', () => {
    it('marks it current', () => {
      render(StaffBibQueue, { items: TWO, pendingTotal: 2, selectedId: 'e2', onSelect: vi.fn(), now: NOW });

      expect(screen.getByRole('button', { name: /Jonas Weber/ })).toHaveAttribute('aria-current', 'true');
      expect(screen.getByRole('button', { name: /Adaeze Obi/ })).not.toHaveAttribute('aria-current');
    });
  });

  describe('when filtering by race text', () => {
    beforeEach(async () => {
      render(StaffBibQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect: vi.fn(), now: NOW });
      await userEvent.type(screen.getByRole('searchbox'), 'berlin');
    });

    it('narrows the list and the count', () => {
      expect(screen.queryByRole('button', { name: /Adaeze Obi/ })).not.toBeInTheDocument();
      expect(screen.getByText('Showing 1 of 2 awaiting review')).toBeInTheDocument();
    });

    describe('and nothing matches', () => {
      it('says so and clears with the button', async () => {
        await userEvent.type(screen.getByRole('searchbox'), 'zzz');

        expect(screen.getByText('No entries match these filters.')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

        expect(screen.getByRole('button', { name: /Adaeze Obi/ })).toBeInTheDocument();
      });
    });
  });

  describe('when filtering by division', () => {
    it('narrows the list', async () => {
      render(StaffBibQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect: vi.fn(), now: NOW });
      await userEvent.selectOptions(screen.getByLabelText('Division'), 'SINGLE_PRO_MEN');

      expect(screen.queryByRole('button', { name: /Adaeze Obi/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Jonas Weber/ })).toBeInTheDocument();
    });
  });

  describe('when ArrowDown is pressed on the first row', () => {
    it('moves focus to the second row', async () => {
      render(StaffBibQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect: vi.fn(), now: NOW });
      screen.getByRole('button', { name: /Adaeze Obi/ }).focus();
      await userEvent.keyboard('{ArrowDown}');

      expect(screen.getByRole('button', { name: /Jonas Weber/ })).toHaveFocus();
    });
  });
});
