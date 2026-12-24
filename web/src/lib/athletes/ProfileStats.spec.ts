import { render, screen } from '@testing-library/svelte';
import ProfileStats from './ProfileStats.svelte';

describe('ProfileStats', () => {
  describe('when the sponsorship total is positive', () => {
    it('shows the formatted dollars', () => {
      render(ProfileStats, { cents: 1_250_000, racesListed: 3, racesTruncated: false, score: 65, band: 'good' });

      expect(screen.getByText('$12,500')).toBeInTheDocument();
      expect(screen.getByText('sponsored to date')).toBeInTheDocument();
    });
  });

  describe('when the sponsorship total is zero', () => {
    it('shows the empty message instead of a dollar amount', () => {
      render(ProfileStats, { cents: 0, racesListed: 2, racesTruncated: false, score: 65, band: 'good' });

      expect(screen.getByText('No sponsorships yet')).toBeInTheDocument();
      expect(screen.queryByText('$0')).not.toBeInTheDocument();
    });
  });

  describe('when entries are truncated', () => {
    it('marks the race count with a plus', () => {
      render(ProfileStats, { cents: 0, racesListed: 50, racesTruncated: true, score: 65, band: 'good' });

      expect(screen.getByText('50+')).toBeInTheDocument();
    });
  });

  describe('always', () => {
    it('shows races listed and the trust meter', () => {
      render(ProfileStats, { cents: 0, racesListed: 7, racesTruncated: false, score: 65, band: 'good' });

      expect(screen.getByText('7')).toBeInTheDocument();
      expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '65');
      expect(screen.getByText('Good standing')).toBeInTheDocument();
    });
  });
});
