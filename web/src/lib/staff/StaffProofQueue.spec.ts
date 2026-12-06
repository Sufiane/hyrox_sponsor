import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffProofQueue from './StaffProofQueue.svelte';
import type { StaffProofItem } from './staff-proof-types.ts';

const NOW = new Date('2026-12-05T12:00:00.000Z');

function item(overrides: Partial<StaffProofItem> = {}): StaffProofItem {
  return {
    auctionId: 'a1',
    athleteId: 'athlete-1',
    athleteName: 'Adaeze Obi',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    zone: 'LEFT_PEC',
    bibNumber: '1234',
    mediaKey: 'sponsorship-proofs/a1/x.jpg',
    mediaKind: 'PHOTO',
    contentType: 'image/jpeg',
    sizeBytes: 2_621_440,
    submittedAt: '2026-12-05T09:00:00.000Z',
    proofDeadlineAt: '2026-12-07T12:00:00.000Z',
    ...overrides,
  };
}

describe('StaffProofQueue', () => {
  describe('when there are no items', () => {
    it('shows the empty state', () => {
      render(StaffProofQueue, { items: [], pendingTotal: 0, selectedAuctionId: null, onSelect: vi.fn(), now: NOW });

      expect(screen.getByText('No proofs awaiting review.')).toBeInTheDocument();
    });
  });

  describe('when items are present', () => {
    beforeEach(() =>
      render(StaffProofQueue, {
        items: [item(), item({ auctionId: 'a2', athleteName: 'Jonas Weber', bibNumber: null, mediaKind: 'VIDEO' })],
        pendingTotal: 2,
        selectedAuctionId: null,
        onSelect: vi.fn(),
        now: NOW,
      }),
    );

    it('renders every field for each item', () => {
      expect(screen.getByText('Adaeze Obi')).toBeInTheDocument();
      expect(screen.getAllByText(/Left pec, Hyrox London/).length).toBe(2);
      expect(screen.getByText('Bib 1234')).toBeInTheDocument();
      expect(screen.getByText(/PHOTO · 2\.5 MB · waiting 3h/)).toBeInTheDocument();
      expect(screen.getAllByText(/Deadline /).length).toBe(2);
      expect(screen.getByText('Jonas Weber')).toBeInTheDocument();
      expect(screen.getByText('Bib no bib')).toBeInTheDocument();
      expect(screen.getByText(/VIDEO/)).toBeInTheDocument();
    });

    it('shows no capped header when the queue fits', () => {
      expect(screen.queryByText(/Showing /)).not.toBeInTheDocument();
    });
  });

  describe('when the queue is capped', () => {
    it('shows the pending totals', () => {
      render(StaffProofQueue, {
        items: [item()],
        pendingTotal: 73,
        selectedAuctionId: null,
        onSelect: vi.fn(),
        now: NOW,
      });

      expect(screen.getByText('Showing 1 of 73')).toBeInTheDocument();
    });
  });

  describe('when an item is selected', () => {
    it('marks the row', () => {
      const rows = render(StaffProofQueue, {
        items: [item(), item({ auctionId: 'a2', athleteName: 'Jonas Weber' })],
        pendingTotal: 2,
        selectedAuctionId: 'a2',
        onSelect: vi.fn(),
        now: NOW,
      });

      const buttons = rows.container.querySelectorAll('button');

      expect(buttons[0]?.getAttribute('aria-current')).toBeNull();
      expect(buttons[1]?.getAttribute('aria-current')).toBe('true');
    });
  });

  describe('when a row is clicked', () => {
    it('selects the row by auction id', async () => {
      const onSelect = vi.fn();

      render(StaffProofQueue, { items: [item()], pendingTotal: 1, selectedAuctionId: null, onSelect, now: NOW });
      await userEvent.click(screen.getByRole('button', { name: /Adaeze Obi/ }));

      expect(onSelect).toHaveBeenCalledWith('a1');
    });
  });

  describe('when the wait is measured in minutes or days', () => {
    it('labels minutes', () => {
      render(StaffProofQueue, {
        items: [item({ submittedAt: '2026-12-05T11:55:00.000Z' })],
        pendingTotal: 1,
        selectedAuctionId: null,
        onSelect: vi.fn(),
        now: NOW,
      });

      expect(screen.getByText(/waiting 5m/)).toBeInTheDocument();
    });

    it('labels days', () => {
      render(StaffProofQueue, {
        items: [item({ submittedAt: '2026-12-03T12:00:00.000Z' })],
        pendingTotal: 1,
        selectedAuctionId: null,
        onSelect: vi.fn(),
        now: NOW,
      });

      expect(screen.getByText(/waiting 2d/)).toBeInTheDocument();
    });
  });
});
