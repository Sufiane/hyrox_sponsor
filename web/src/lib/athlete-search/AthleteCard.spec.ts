import { render, screen } from '@testing-library/svelte';
import AthleteCard from './AthleteCard.svelte';
import { athleteItem } from './test-fixtures.ts';

describe('AthleteCard', () => {
  describe('with a full athlete', () => {
    beforeEach(() => {
      render(AthleteCard, { athlete: athleteItem({ id: 'a/b' }) });
    });

    it('links the display name to the encoded profile', () => {
      expect(screen.getByRole('link', { name: /Sam K\./ })).toHaveAttribute('href', '/athletes/a%2Fb');
    });

    it('shows sponsorship, races, open auctions and trust score', () => {
      expect(screen.getByText('Sponsored $12,500')).toBeInTheDocument();
      expect(screen.getByText('2 upcoming races')).toBeInTheDocument();
      expect(screen.getByText('Open auctions')).toBeInTheDocument();
      expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '65');
    });
  });

  describe('when sponsorship is zero', () => {
    it('hides the sponsored line', () => {
      render(AthleteCard, { athlete: athleteItem({ lifetimeSponsorshipCents: 0 }) });

      expect(screen.queryByText(/Sponsored/)).toBeNull();
    });
  });

  describe('when there is one upcoming race', () => {
    it('uses the singular', () => {
      render(AthleteCard, { athlete: athleteItem({ upcomingRaceCount: 1 }) });

      expect(screen.getByText('1 upcoming race')).toBeInTheDocument();
    });
  });

  describe('when the athlete shares a country', () => {
    it('shows the flag and code', () => {
      render(AthleteCard, { athlete: athleteItem({ country: 'ES' }) });

      expect(screen.getByTitle('Spain')).toHaveTextContent('ES');
    });
  });

  describe('when the country is null', () => {
    it('shows no flag', () => {
      render(AthleteCard, { athlete: athleteItem({ country: null }) });

      expect(document.querySelector('[title]')).toBeNull();
    });
  });

  describe('when there are no upcoming races', () => {
    it('hides the race count', () => {
      render(AthleteCard, { athlete: athleteItem({ upcomingRaceCount: 0 }) });

      expect(screen.queryByText(/upcoming/)).toBeNull();
    });
  });

  describe('when no auction is open', () => {
    it('hides the badge', () => {
      render(AthleteCard, { athlete: athleteItem({ hasOpenAuctions: false }) });

      expect(screen.queryByText('Open auctions')).toBeNull();
    });
  });
});
