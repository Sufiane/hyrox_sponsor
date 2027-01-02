import { render, screen } from '@testing-library/svelte';
import type { AthleteProfile } from '../../../lib/athletes/athlete-profile-api.ts';
import { fixtureEntry, fixtureZones } from '../../../lib/athletes/profile-fixtures.ts';
import AthletePage from './+page.svelte';

vi.mock('../../../lib/body-zones/BodyZoneSpotlight.svelte', async () => ({
  default: (await import('../../../lib/athletes/BodyZoneSpotlightStub.test.svelte')).default,
}));

vi.mock('$app/state', () => ({
  page: {
    url: new URL('https://hyrox.example/athletes/ath_1?division=x#top'),
    params: { athleteId: 'ath_1' },
  },
}));

const DATA: AthleteProfile = {
  displayName: 'Sam K.',
  country: 'ES',
  trust: { score: 65, band: 'good' },
  lifetimeSponsorshipCents: 1_250_000,
  entriesTruncated: false,
  entries: [],
};

describe('athlete public profile page', () => {
  beforeEach(() => {
    render(AthletePage, { data: DATA });
  });

  it('is indexable with a canonical for the profile', () => {
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://hyrox.example/athletes/ath_1',
    );
  });

  it('sets the title from the display name', () => {
    expect(document.title).toBe('Sam K. on Hyrox Sponsor');
  });

  it('shows name, sponsorship total and race history heading', () => {
    expect(screen.getByRole('heading', { level: 1, name: 'Sam K.' })).toBeInTheDocument();
    expect(screen.getByText('$12,500')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Race history' })).toBeInTheDocument();
  });

  it('shows the country in the header', () => {
    expect(screen.getByText('ES')).toBeInTheDocument();
  });

  it('shows the trust score as a meter', () => {
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '65');
  });

  it('offers a sponsor CTA to all races when no race is upcoming', () => {
    expect(screen.getByRole('link', { name: 'Browse all races' })).toHaveAttribute('href', '/results');
  });
});

describe('athlete public profile page sharing', () => {
  beforeEach(() => {
    render(AthletePage, { data: DATA });
  });

  it('shows a share button', () => {
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
  });

  it('sets open graph tags from the route id without query or hash', () => {
    const content = (property: string): string | null =>
      document.head.querySelector(`meta[property="${property}"]`)?.getAttribute('content') ?? null;

    expect(content('og:title')).toBe('Sam K. on Hyrox Sponsor');
    expect(content('og:description')).toBe(
      "Sponsor Sam K.'s Hyrox race on Hyrox Sponsor. See their verified results and trust score.",
    );
    expect(content('og:url')).toBe('https://hyrox.example/athletes/ath_1');
    expect(content('og:type')).toBe('website');
  });
});

describe('athlete public profile page with race entries', () => {
  const BASE_ENTRY = fixtureEntry({ date: '2025-01-18T09:00:00.000Z', zones: null });

  beforeEach(() => {
    render(AthletePage, {
      data: {
        ...DATA,
        entries: [
          { ...BASE_ENTRY, result: { finishTimeSeconds: 4321, verified: true } },
          {
            ...BASE_ENTRY,
            raceId: 'race-2',
            raceName: 'Hyrox Paris',
            result: { finishTimeSeconds: 5400, verified: false },
          },
          {
            ...BASE_ENTRY,
            raceId: 'race-3',
            raceName: 'Hyrox Tokyo',
            date: '2999-01-01T09:00:00.000Z',
            zones: fixtureZones({ LEFT_PEC: 'sponsored' }),
          },
          {
            ...BASE_ENTRY,
            raceId: 'race-4',
            raceName: 'Hyrox Rome',
            date: '2999-06-01T09:00:00.000Z',
            zones: fixtureZones(),
          },
        ],
      },
    });
  });

  it('shows the sponsorship total', () => {
    expect(screen.getByText('$12,500')).toBeInTheDocument();
  });

  it('shows each race with its result state', () => {
    expect(screen.getByRole('link', { name: 'Hyrox Berlin' })).toBeInTheDocument();
    expect(screen.getByText('1:12:01')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('1:30:00')).toBeInTheDocument();
    expect(screen.getByText(/Unverified/)).toBeInTheDocument();
    expect(screen.getAllByText('Upcoming')).toHaveLength(2);
  });

  it('offers a race switcher for the upcoming races only', () => {
    expect(screen.getByRole('group', { name: 'Race' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hyrox Tokyo/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Hyrox Rome/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hyrox Berlin/ })).not.toBeInTheDocument();
  });

  it('links the sponsor CTA to the nearest upcoming race', () => {
    expect(screen.getByRole('link', { name: 'See Hyrox Tokyo — next race' })).toHaveAttribute(
      'href',
      '/results/race-3?division=SINGLE_OPEN_MEN',
    );
  });
});
