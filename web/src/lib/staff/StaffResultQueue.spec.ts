import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffResultQueue from './StaffResultQueue.svelte';
import type { StaffResultItem } from './staff-result-types.ts';

const NOW = new Date('2026-12-05T12:00:00.000Z');

function item(overrides: Partial<StaffResultItem> = {}): StaffResultItem {
  return {
    raceResultId: 'r1',
    athleteId: 'athlete-1',
    athleteName: 'Adaeze Obi',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    division: 'SINGLE_OPEN_MEN',
    bibNumber: '1234',
    bibVerificationStatus: 'VERIFIED',
    finishTimeSeconds: 4_325,
    hasProofUrl: true,
    submittedAt: '2026-12-05T09:00:00.000Z',
    ...overrides,
  };
}

const TWO = [
  item(),
  item({
    raceResultId: 'r2',
    athleteName: 'Jonas Weber',
    raceName: 'Hyrox Berlin',
    division: 'SINGLE_PRO_MEN',
    bibNumber: null,
    bibVerificationStatus: 'PENDING',
  }),
];

describe('StaffResultQueue', () => {
  describe('when there are no items', () => {
    it('shows the empty state', () => {
      render(StaffResultQueue, { items: [], pendingTotal: 0, selectedId: null, onSelect: vi.fn(), now: NOW });

      expect(screen.getByText('No race results awaiting review.')).toBeInTheDocument();
    });
  });

  describe('when items are present', () => {
    beforeEach(() =>
      render(StaffResultQueue, { items: TWO, pendingTotal: 4, selectedId: null, onSelect: vi.fn(), now: NOW }),
    );

    it('labels every number on a row', () => {
      const row = screen.getByRole('button', { name: /Adaeze Obi/ });

      expect(within(row).getByText('Finish time')).toBeInTheDocument();
      expect(within(row).getByText('1:12:05')).toBeInTheDocument();
      expect(within(row).getByText('Division')).toBeInTheDocument();
      expect(within(row).getByText('Singles Open Men')).toBeInTheDocument();
      expect(within(row).getByText('Bib')).toBeInTheDocument();
      expect(within(row).getByText('1234')).toBeInTheDocument();
      expect(within(row).getByText('Waiting')).toBeInTheDocument();
      expect(within(row).getByText('3h')).toBeInTheDocument();
    });

    it('flags a bib that is not verified', () => {
      expect(
        within(screen.getByRole('button', { name: /Jonas Weber/ })).getByText('Bib not verified'),
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole('button', { name: /Adaeze Obi/ })).queryByText('Bib not verified'),
      ).not.toBeInTheDocument();
    });

    it('shows the count against the pending total', () => {
      expect(screen.getByText('Showing 2 of 4 awaiting review')).toBeInTheDocument();
    });
  });

  describe('when a row is clicked', () => {
    it('selects it', async () => {
      const onSelect = vi.fn();

      render(StaffResultQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect, now: NOW });
      await userEvent.click(screen.getByRole('button', { name: /Jonas Weber/ }));

      expect(onSelect).toHaveBeenCalledWith('r2');
    });
  });

  describe('when filtering by race text', () => {
    it('narrows the list', async () => {
      render(StaffResultQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect: vi.fn(), now: NOW });
      await userEvent.type(screen.getByRole('searchbox'), 'berlin');

      expect(screen.queryByRole('button', { name: /Adaeze Obi/ })).not.toBeInTheDocument();
      expect(screen.getByText('Showing 1 of 2 awaiting review')).toBeInTheDocument();
    });
  });

  describe('when filtering by division', () => {
    it('narrows the list', async () => {
      render(StaffResultQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect: vi.fn(), now: NOW });
      await userEvent.selectOptions(screen.getByLabelText('Division'), 'SINGLE_PRO_MEN');

      expect(screen.queryByRole('button', { name: /Adaeze Obi/ })).not.toBeInTheDocument();
    });
  });

  describe('when nothing matches the filters', () => {
    it('says so', async () => {
      render(StaffResultQueue, { items: TWO, pendingTotal: 2, selectedId: null, onSelect: vi.fn(), now: NOW });
      await userEvent.type(screen.getByRole('searchbox'), 'zzz');

      expect(screen.getByText('No results match these filters.')).toBeInTheDocument();
    });
  });
});
