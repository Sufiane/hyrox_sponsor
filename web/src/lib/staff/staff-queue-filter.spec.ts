import { divisionOptions, filterQueue } from './staff-queue-filter.ts';

interface Row {
  raceName: string;
  athleteName: string;
  division: string;
}

const ROWS: Row[] = [
  { raceName: 'Hyrox London', athleteName: 'Adaeze Obi', division: 'SINGLE_OPEN_MEN' },
  { raceName: 'Hyrox Berlin', athleteName: 'Jonas Weber', division: 'SINGLE_PRO_MEN' },
  { raceName: 'Hyrox London', athleteName: 'Mia Chen', division: 'SINGLE_OPEN_MEN' },
];

describe('filterQueue', () => {
  describe('when no filter is set', () => {
    it('returns every row', () => {
      expect(filterQueue(ROWS, '', '')).toEqual(ROWS);
    });
  });

  describe('when the query matches a race name case-insensitively', () => {
    it('returns matching rows', () => {
      expect(filterQueue(ROWS, ' berlin ', '').map((row) => row.athleteName)).toEqual(['Jonas Weber']);
    });
  });

  describe('when the query matches an athlete name', () => {
    it('returns matching rows', () => {
      expect(filterQueue(ROWS, 'mia', '').map((row) => row.athleteName)).toEqual(['Mia Chen']);
    });
  });

  describe('when a division is chosen', () => {
    it('returns only that division', () => {
      expect(filterQueue(ROWS, '', 'SINGLE_PRO_MEN')).toHaveLength(1);
    });
  });

  describe('when query and division are combined', () => {
    it('applies both', () => {
      expect(filterQueue(ROWS, 'london', 'SINGLE_PRO_MEN')).toEqual([]);
    });
  });
});

describe('divisionOptions', () => {
  it('lists each division once with its label, sorted by label', () => {
    expect(divisionOptions(ROWS)).toEqual([
      { value: 'SINGLE_OPEN_MEN', label: 'Singles Open Men' },
      { value: 'SINGLE_PRO_MEN', label: 'Singles Pro Men' },
    ]);
  });
});
