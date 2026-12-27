import { render, screen } from '@testing-library/svelte';
import EntryContextBanner from './EntryContextBanner.svelte';

describe('EntryContextBanner', () => {
  describe('when an entry is given', () => {
    it('says prices apply to all races and names the race', () => {
      render(EntryContextBanner, {
        entry: {
          raceEntryId: 'e 1',
          raceName: 'Hyrox Berlin',
          raceDate: '2026-10-10T08:00:00.000Z',
          timezone: 'Europe/Berlin',
          division: 'SINGLE_PRO_MEN',
          bibVerificationStatus: 'PENDING',
          resultStatus: null,
        },
      });

      expect(screen.getByText('These prices apply to all your races, not just Hyrox Berlin.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to entry' })).toHaveAttribute('href', '/account/entries/e%201');
    });
  });
});
