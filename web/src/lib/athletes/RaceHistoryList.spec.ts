import { render, screen, within } from '@testing-library/svelte';
import type { ProfileEntry } from './athlete-profile-api.ts';
import RaceHistoryList from './RaceHistoryList.svelte';

const NOW = new Date('2026-12-01T00:00:00.000Z');

const ENTRY: ProfileEntry = {
  raceId: 'r 1',
  raceName: 'Hyrox Chicago',
  location: 'Chicago',
  date: '2026-09-01T10:00:00.000Z',
  timezone: 'America/Chicago',
  division: 'SINGLE_PRO_MEN',
  result: null,
  zones: null,
};

function row(): HTMLElement {
  return screen.getByRole('listitem');
}

describe('RaceHistoryList', () => {
  describe('when an entry is rendered', () => {
    it('shows race details and links to the division results', () => {
      render(RaceHistoryList, { entries: [ENTRY], truncated: false, now: NOW });

      expect(screen.getByRole('link', { name: 'Hyrox Chicago' })).toHaveAttribute(
        'href',
        '/results/r%201?division=SINGLE_PRO_MEN',
      );
      expect(within(row()).getByText('Chicago · 1 September 2026 · Singles Pro Men')).toBeInTheDocument();
    });
  });

  describe('when the result is null', () => {
    describe('and the race is in the past', () => {
      it('shows No result yet', () => {
        render(RaceHistoryList, { entries: [ENTRY], truncated: false, now: NOW });

        expect(within(row()).getByText('No result yet')).toBeInTheDocument();
      });
    });

    describe('and the race is in the future', () => {
      it('shows Upcoming', () => {
        render(RaceHistoryList, {
          entries: [{ ...ENTRY, date: '2027-03-01T10:00:00.000Z' }],
          truncated: false,
          now: NOW,
        });

        expect(within(row()).getByText('Upcoming')).toBeInTheDocument();
        expect(within(row()).queryByText('No result yet')).not.toBeInTheDocument();
      });
    });
  });

  describe('when the result is unverified', () => {
    it('shows the time with an Unverified marker', () => {
      render(RaceHistoryList, {
        entries: [{ ...ENTRY, result: { finishTimeSeconds: 4321, verified: false } }],
        truncated: false,
        now: NOW,
      });

      expect(within(row()).getByText('1:12:01')).toBeInTheDocument();
      expect(within(row()).getByText(/Unverified/)).toBeInTheDocument();
    });
  });

  describe('when the result is verified', () => {
    it('shows the time with a Verified marker', () => {
      render(RaceHistoryList, {
        entries: [{ ...ENTRY, result: { finishTimeSeconds: 4321, verified: true } }],
        truncated: false,
        now: NOW,
      });

      expect(within(row()).getByText('1:12:01')).toBeInTheDocument();
      expect(within(row()).getByText(/Verified/)).toBeInTheDocument();
      expect(within(row()).queryByText(/Unverified/)).not.toBeInTheDocument();
    });
  });

  describe('when entries are truncated', () => {
    it('shows the cap note', () => {
      render(RaceHistoryList, { entries: [ENTRY], truncated: true, now: NOW });

      expect(screen.getByText('Showing the 1 most recent races')).toBeInTheDocument();
    });
  });

  describe('when entries are not truncated', () => {
    it('hides the cap note', () => {
      render(RaceHistoryList, { entries: [ENTRY], truncated: false, now: NOW });

      expect(screen.queryByText(/most recent races/)).not.toBeInTheDocument();
    });
  });
});
