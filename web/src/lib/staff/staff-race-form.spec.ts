import { buildPatch, divisionLabel, fromDatetimeLocal, raceToInput, toDatetimeLocal } from './staff-race-form.ts';
import type { StaffRace } from './staff-race-types.ts';

const RACE: StaffRace = {
  id: 'r1',
  name: 'Hyrox London',
  date: '2026-12-01T09:30:00.000Z',
  timezone: 'Europe/London',
  location: 'London',
  venue: null,
  country: 'GB',
  divisions: ['SINGLE_OPEN_MEN', 'RELAY_MIXED'],
  resultSource: 'MANUAL_PROOF',
  archivedAt: null,
};

describe('staff race form helpers', () => {
  it('labels divisions', () => {
    expect(divisionLabel('DOUBLES_OPEN_MIXED')).toBe('Doubles Open Mixed');
  });

  it('round-trips the date through datetime-local', () => {
    expect(toDatetimeLocal(RACE.date)).toBe('2026-12-01T09:30');
    expect(fromDatetimeLocal('2026-12-01T09:30')).toBe(RACE.date);
  });

  describe('buildPatch', () => {
    describe('when nothing changed', () => {
      it('returns an empty patch', () => {
        const input = raceToInput(RACE);

        expect(buildPatch(input, { ...input, divisions: [...input.divisions].reverse() })).toEqual({});
      });
    });

    describe('when fields changed', () => {
      it('returns only the changed fields', () => {
        const input = raceToInput(RACE);

        expect(buildPatch(input, { ...input, venue: ' Excel ', divisions: ['RELAY_MIXED'] })).toEqual({
          venue: 'Excel',
          divisions: ['RELAY_MIXED'],
        });
      });
    });
  });
});
