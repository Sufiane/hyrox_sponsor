import { render, screen, within } from '@testing-library/svelte';
import EntryList from './EntryList.svelte';
import type { OwnEntry } from './results-types.ts';

const ENTRY: OwnEntry = {
  raceEntryId: 'e 1',
  raceName: 'Hyrox Berlin',
  raceDate: '2026-10-10T23:30:00.000Z',
  timezone: 'Europe/Berlin',
  division: 'SINGLE_PRO_MEN',
  bibVerificationStatus: 'PENDING',
  resultStatus: null,
};

function cards(): HTMLElement {
  return screen.getByRole('list', { name: 'Your race entries' });
}

describe('EntryList table (md and up)', () => {
  describe('when an entry has no result', () => {
    it('shows details and a Manage entry link', () => {
      render(EntryList, { entries: [ENTRY] });

      const row = screen.getByRole('row', { name: /Hyrox Berlin/ });

      expect(within(row).getByText('11 October 2026')).toBeInTheDocument();
      expect(within(row).getByText('Singles Pro Men')).toBeInTheDocument();
      expect(within(row).getByText('Awaiting review')).toBeInTheDocument();
      expect(within(row).getByText('No result')).toBeInTheDocument();
      expect(within(row).getByRole('link', { name: 'Manage entry for Hyrox Berlin' })).toHaveAttribute(
        'href',
        '/account/entries/e%201',
      );
    });
  });

  describe('when the bib is verified', () => {
    it('shows add result and floor prices links', () => {
      render(EntryList, { entries: [{ ...ENTRY, bibVerificationStatus: 'VERIFIED' }] });

      const row = screen.getByRole('row', { name: /Hyrox Berlin/ });

      expect(within(row).getByRole('link', { name: 'Add result for Hyrox Berlin' })).toHaveAttribute(
        'href',
        '/results/submit/e%201',
      );
      expect(within(row).getByRole('link', { name: 'Floor prices for Hyrox Berlin' })).toHaveAttribute(
        'href',
        '/account/floor-prices?entry=e%201',
      );
    });
  });

  describe('when the bib is rejected', () => {
    it('shows an upload a new document link', () => {
      render(EntryList, { entries: [{ ...ENTRY, bibVerificationStatus: 'REJECTED' }] });

      expect(
        within(screen.getByRole('row', { name: /Hyrox Berlin/ })).getByRole('link', {
          name: 'Upload a new document for Hyrox Berlin',
        }),
      ).toHaveAttribute('href', '/account/entries/e%201');
    });
  });

  describe('when an entry has a result', () => {
    it('shows its status and an Edit result link', () => {
      render(EntryList, {
        entries: [{ ...ENTRY, resultStatus: 'REJECTED', bibVerificationStatus: 'VERIFIED' }],
      });

      const row = screen.getByRole('row', { name: /Hyrox Berlin/ });

      expect(within(row).getByText('Rejected')).toBeInTheDocument();
      expect(within(row).getByRole('link', { name: 'Edit result for Hyrox Berlin' })).toBeInTheDocument();
    });
  });

  describe('when an entry has a payout hold', () => {
    it('shows the payout state in its row', () => {
      render(EntryList, { entries: [ENTRY], holdKinds: { 'e 1': 'AWAITING_PAYOUT' } });

      expect(within(screen.getByRole('row', { name: /Hyrox Berlin/ })).getByText('Payout on hold')).toBeInTheDocument();
    });
  });

  describe('when the entry has no hold', () => {
    it('shows a dash for the payout state', () => {
      render(EntryList, { entries: [ENTRY], holdKinds: {} });

      expect(within(screen.getByRole('row', { name: /Hyrox Berlin/ })).getByText('-')).toBeInTheDocument();
    });
  });
});

describe('EntryList when hold state is unknown', () => {
  it('hides the Payout column instead of showing dashes', () => {
    render(EntryList, { entries: [ENTRY] });

    expect(screen.queryByRole('columnheader', { name: 'Payout' })).toBeNull();
    expect(within(screen.getByRole('row', { name: /Hyrox Berlin/ })).queryByText('-')).toBeNull();
  });

  it('shows no payout pill on cards', () => {
    render(EntryList, { entries: [ENTRY], holdKinds: null });

    expect(within(cards()).queryByText(/Payout on hold|Auction waiting/)).toBeNull();
  });
});

describe('EntryList cards (below md)', () => {
  it('is hidden from md up so the table is the only variant read at desktop widths', () => {
    render(EntryList, { entries: [ENTRY] });

    expect(cards()).toHaveClass('md:hidden');
    expect(screen.getByRole('table').parentElement).toHaveClass('hidden', 'md:block');
  });

  describe('when an entry has no result', () => {
    it('shows race, date, division, status pills and a Manage entry action', () => {
      render(EntryList, { entries: [ENTRY] });

      const card = cards();

      expect(within(card).getByText('Hyrox Berlin')).toBeInTheDocument();
      expect(within(card).getByText(/11 October 2026/)).toBeInTheDocument();
      expect(within(card).getByText(/Singles Pro Men/)).toBeInTheDocument();
      expect(within(card).getByText('Bib: Awaiting review')).toBeInTheDocument();
      expect(within(card).getByText('Result: No result')).toBeInTheDocument();
      expect(within(card).getByRole('link', { name: 'Manage entry for Hyrox Berlin' })).toHaveAttribute(
        'href',
        '/account/entries/e%201',
      );
    });
  });

  describe('when an entry has a result', () => {
    it('shows an Edit result action and the result pill', () => {
      render(EntryList, {
        entries: [{ ...ENTRY, resultStatus: 'VERIFIED', bibVerificationStatus: 'VERIFIED' }],
      });

      expect(within(cards()).getByText('Result: Verified')).toBeInTheDocument();
      expect(within(cards()).getByRole('link', { name: 'Edit result for Hyrox Berlin' })).toBeInTheDocument();
    });
  });

  describe('when an entry has a payout hold', () => {
    it('shows the payout state pill', () => {
      render(EntryList, { entries: [ENTRY], holdKinds: { 'e 1': 'AWAITING_OPEN' } });

      expect(within(cards()).getByText('Auction waiting to open')).toBeInTheDocument();
    });
  });

  describe('when the entry has no hold', () => {
    it('shows no payout pill', () => {
      render(EntryList, { entries: [ENTRY] });

      expect(within(cards()).queryByText(/Payout on hold|Auction waiting/)).toBeNull();
    });
  });

  describe('when there are several entries', () => {
    it('renders one card per entry', () => {
      render(EntryList, { entries: [ENTRY, { ...ENTRY, raceEntryId: 'e2', raceName: 'Hyrox Paris' }] });

      expect(within(cards()).getAllByText(/^Hyrox (Berlin|Paris)$/)).toHaveLength(2);
    });
  });
});

describe('EntryList empty state', () => {
  describe('when there are no entries', () => {
    it('invites the athlete to add a race', () => {
      render(EntryList, { entries: [] });

      expect(screen.getByText('You have no race entries yet.')).toBeInTheDocument();
      expect(screen.getByText(/we will guide you through the bib check/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Add race' })).toHaveAttribute('href', '/account/entries/new');
    });
  });
});
