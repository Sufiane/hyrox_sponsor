import { render, screen } from '@testing-library/svelte';
import type { RacePageData } from '../../../lib/results/results-loaders.ts';
import RacePage from './+page.svelte';

const DATA: RacePageData = {
  race: {
    id: 'race 1',
    name: 'Hyrox Berlin',
    location: 'Berlin',
    date: '2999-01-18T09:00:00.000Z',
    timezone: 'Europe/Berlin',
    divisions: [],
  },
  division: null,
  page: 1,
  results: null,
};

describe('race results page', () => {
  describe('when the race has no published results', () => {
    beforeEach(() => {
      render(RacePage, { data: DATA });
    });

    it('links to the auctions of this race', () => {
      expect(screen.getByRole('link', { name: 'Sponsor zones in this race' })).toHaveAttribute(
        'href',
        '/auctions?raceId=race%201',
      );
    });
  });
});
