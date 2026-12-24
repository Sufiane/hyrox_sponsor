import { render, screen } from '@testing-library/svelte';
import SponsorCta from './SponsorCta.svelte';

describe('SponsorCta', () => {
  describe('when a next race is known', () => {
    beforeEach(() => {
      render(SponsorCta, {
        displayName: 'Sam K.',
        nextRace: { raceId: 'race 1', raceName: 'Hyrox Berlin', division: 'SINGLE_OPEN_MEN' },
      });
    });

    it('links the CTA to the next race division results', () => {
      expect(screen.getByRole('link', { name: 'See Hyrox Berlin — next race' })).toHaveAttribute(
        'href',
        '/results/race%201?division=SINGLE_OPEN_MEN',
      );
    });

    it('also links to all races', () => {
      expect(screen.getByRole('link', { name: 'All races' })).toHaveAttribute('href', '/results');
    });
  });

  describe('when no next race is known', () => {
    beforeEach(() => {
      render(SponsorCta, { displayName: 'Sam K.', nextRace: null });
    });

    it('links the CTA to all races', () => {
      expect(screen.getByRole('link', { name: 'Browse all races' })).toHaveAttribute('href', '/results');
    });
  });

  describe('always', () => {
    beforeEach(() => {
      render(SponsorCta, { displayName: 'Sam K.', nextRace: null });
    });

    it('explains escrow and shows sponsor heading', () => {
      expect(screen.getByRole('heading', { name: 'Sponsor Sam K.' })).toBeInTheDocument();
      expect(screen.getByText(/held in escrow until staff accept race proof/)).toBeInTheDocument();
    });

    it('shows example front body zones', () => {
      for (const label of ['Left pec', 'Right pec', 'Left arm', 'Right arm', 'Left thigh', 'Right thigh']) {
        expect(screen.getByText(label)).toBeInTheDocument();
      }
    });
  });
});
