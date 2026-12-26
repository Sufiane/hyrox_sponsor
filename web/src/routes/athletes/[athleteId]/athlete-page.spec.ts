import { render, screen } from '@testing-library/svelte';
import type { AthleteProfile } from '../../../lib/athletes/athlete-profile-api.ts';
import AthletePage from './+page.svelte';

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

  it('asks search engines not to index the page', () => {
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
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
  const BASE_ENTRY = {
    raceId: 'race-1',
    raceName: 'Hyrox Berlin',
    location: 'Berlin',
    date: '2025-01-18T09:00:00.000Z',
    timezone: 'Europe/Berlin',
    division: 'SINGLE_OPEN_MEN',
    result: null,
  };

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
          { ...BASE_ENTRY, raceId: 'race-3', raceName: 'Hyrox Tokyo', date: '2999-01-01T09:00:00.000Z' },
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
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
  });

  it('links the sponsor CTA to the nearest upcoming race', () => {
    expect(screen.getByRole('link', { name: 'See Hyrox Tokyo — next race' })).toHaveAttribute(
      'href',
      '/results/race-3?division=SINGLE_OPEN_MEN',
    );
  });
});
