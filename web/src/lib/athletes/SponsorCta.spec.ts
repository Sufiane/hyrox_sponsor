import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { UpcomingRace } from './SponsorCta.svelte';
import SponsorCta from './SponsorCta.svelte';
import { fixtureEntry, fixtureZones } from './profile-fixtures.ts';

vi.mock('../body-zones/BodyZoneSpotlight.svelte', async () => ({
  default: (await import('./BodyZoneSpotlightStub.test.svelte')).default,
}));

function upcomingRace(overrides: Partial<UpcomingRace> = {}): UpcomingRace {
  return { ...fixtureEntry(), zones: fixtureZones(), ...overrides };
}

const BERLIN = upcomingRace({
  raceId: 'race 1',
  raceName: 'Hyrox Berlin',
  date: '2999-01-18T09:00:00.000Z',
  zones: fixtureZones({ LEFT_PEC: 'sponsored' }),
});
const PARIS = upcomingRace({
  raceId: 'race-2',
  raceName: 'Hyrox Paris',
  division: 'DOUBLES_MEN',
  date: '2999-03-14T09:00:00.000Z',
  timezone: 'Europe/Paris',
  zones: fixtureZones({ LEFT_PEC: 'held' }),
});

function shownZones(): string[] {
  return JSON.parse(screen.getByTestId('spotlight-stub').dataset.zones ?? '[]') as string[];
}

describe('SponsorCta', () => {
  describe('when no race is upcoming', () => {
    beforeEach(() => {
      render(SponsorCta, { displayName: 'Sam K.', upcoming: [] });
    });

    it('links the CTA to all races', () => {
      expect(screen.getByRole('link', { name: 'Browse all races' })).toHaveAttribute('href', '/results');
    });

    it('shows every zone as available', () => {
      expect(shownZones()).toHaveLength(9);
      expect(shownZones().every((zone) => zone.endsWith(':available'))).toBe(true);
    });

    it('shows no race switcher', () => {
      expect(screen.queryByRole('group', { name: 'Race' })).not.toBeInTheDocument();
    });
  });

  describe('when one race is upcoming', () => {
    beforeEach(() => {
      render(SponsorCta, { displayName: 'Sam K.', upcoming: [BERLIN] });
    });

    it('links the CTA to the race division results', () => {
      expect(screen.getByRole('link', { name: 'See Hyrox Berlin — next race' })).toHaveAttribute(
        'href',
        '/results/race%201?division=SINGLE_OPEN_MEN',
      );
    });

    it('also links to all races', () => {
      expect(screen.getByRole('link', { name: 'All races' })).toHaveAttribute('href', '/results');
    });

    it('passes the race zones to the spotlight', () => {
      expect(shownZones()).toContain('LEFT_PEC:sponsored');
    });

    it('shows no race switcher', () => {
      expect(screen.queryByRole('group', { name: 'Race' })).not.toBeInTheDocument();
    });
  });

  describe('when several races are upcoming', () => {
    beforeEach(() => {
      render(SponsorCta, { displayName: 'Sam K.', upcoming: [PARIS, BERLIN] });
    });

    it('names the switcher group', () => {
      expect(screen.getByRole('group', { name: 'Race' })).toBeInTheDocument();
    });

    it('lists races earliest first', () => {
      const names = screen.getAllByRole('button').map((button) => button.textContent ?? '');

      expect(names[0]).toContain('Hyrox Berlin');
      expect(names[1]).toContain('Hyrox Paris');
    });

    it('selects the earliest race by default', () => {
      expect(screen.getByRole('button', { name: /Hyrox Berlin/ })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: /Hyrox Paris/ })).toHaveAttribute('aria-pressed', 'false');
      expect(shownZones()).toContain('LEFT_PEC:sponsored');
    });

    it('labels the earliest race as the next race', () => {
      expect(screen.getByRole('link', { name: 'See Hyrox Berlin — next race' })).toBeInTheDocument();
    });

    describe('when a zone is selected and the race is switched', () => {
      beforeEach(async () => {
        await userEvent.click(screen.getByRole('button', { name: 'pick zone' }));
        await userEvent.click(screen.getByRole('button', { name: /Hyrox Paris/ }));
      });

      it('clears the zone selection', () => {
        expect(screen.getByTestId('spotlight-stub').dataset.selected).toBe('');
      });
    });

    describe('when another race is chosen', () => {
      beforeEach(async () => {
        await userEvent.click(screen.getByRole('button', { name: /Hyrox Paris/ }));
      });

      it('marks it pressed', () => {
        expect(screen.getByRole('button', { name: /Hyrox Paris/ })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: /Hyrox Berlin/ })).toHaveAttribute('aria-pressed', 'false');
      });

      it('updates the CTA link and label without claiming next race', () => {
        expect(screen.getByRole('link', { name: 'See Hyrox Paris' })).toHaveAttribute(
          'href',
          '/results/race-2?division=DOUBLES_MEN',
        );
      });

      it('passes its zones to the spotlight', () => {
        expect(shownZones()).toContain('LEFT_PEC:held');
      });
    });
  });

  describe('when a zone is selected', () => {
    describe('when the zone has an open auction', () => {
      beforeEach(async () => {
        const race = upcomingRace({
          ...BERLIN,
          zones: fixtureZones({ LEFT_PEC: 'held' }, { LEFT_PEC: 'auc 1' }),
        });

        render(SponsorCta, { displayName: 'Sam K.', upcoming: [race] });
        await userEvent.click(screen.getByRole('button', { name: 'pick zone' }));
      });

      it('links the CTA to the auction', () => {
        expect(screen.getByRole('link', { name: 'View auction for Left pec' })).toHaveAttribute(
          'href',
          '/auctions/auc%201',
        );
      });

      it('drops the race CTA', () => {
        expect(screen.queryByRole('link', { name: /See Hyrox Berlin/ })).not.toBeInTheDocument();
      });
    });

    describe('when the zone is sponsored with an auction', () => {
      it('offers the final price', async () => {
        const race = upcomingRace({
          ...BERLIN,
          zones: fixtureZones({ LEFT_PEC: 'sponsored' }, { LEFT_PEC: 'auc_9' }),
        });

        render(SponsorCta, { displayName: 'Sam K.', upcoming: [race] });
        await userEvent.click(screen.getByRole('button', { name: 'pick zone' }));

        expect(screen.getByRole('link', { name: 'See final price for Left pec' })).toHaveAttribute(
          'href',
          '/auctions/auc_9',
        );
      });
    });

    describe('when the zone has no auction', () => {
      it('keeps the race CTA', async () => {
        render(SponsorCta, { displayName: 'Sam K.', upcoming: [BERLIN] });
        await userEvent.click(screen.getByRole('button', { name: 'pick zone' }));

        expect(screen.getByRole('link', { name: 'See Hyrox Berlin — next race' })).toBeInTheDocument();
      });
    });
  });

  describe('when the selected race disappears from upcoming', () => {
    it('falls back to the earliest remaining race', async () => {
      const view = render(SponsorCta, { displayName: 'Sam K.', upcoming: [PARIS, BERLIN] });
      await userEvent.click(screen.getByRole('button', { name: /Hyrox Paris/ }));
      await view.rerender({ displayName: 'Sam K.', upcoming: [BERLIN] });

      expect(screen.getByRole('link', { name: 'See Hyrox Berlin — next race' })).toBeInTheDocument();
    });
  });

  describe('always', () => {
    beforeEach(() => {
      render(SponsorCta, { displayName: 'Sam K.', upcoming: [] });
    });

    it('explains escrow and shows sponsor heading', () => {
      expect(screen.getByRole('heading', { name: 'Sponsor Sam K.' })).toBeInTheDocument();
      expect(screen.getByText(/held in escrow until staff accept race proof/)).toBeInTheDocument();
    });
  });
});
