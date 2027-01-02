export const RACE_DIVISIONS = [
  'SINGLE_OPEN_MEN',
  'SINGLE_OPEN_WOMEN',
  'SINGLE_PRO_MEN',
  'SINGLE_PRO_WOMEN',
  'DOUBLES_OPEN_MEN',
  'DOUBLES_OPEN_WOMEN',
  'DOUBLES_OPEN_MIXED',
  'DOUBLES_PRO_MEN',
  'DOUBLES_PRO_WOMEN',
  'RELAY_MEN',
  'RELAY_WOMEN',
  'RELAY_MIXED',
] as const;

export type RaceDivision = (typeof RACE_DIVISIONS)[number];
export type RaceResultSource = 'MANUAL_PROOF' | 'OFFICIAL_IMPORT';

export interface StaffRace {
  id: string;
  name: string;
  date: string;
  timezone: string;
  location: string;
  venue: string | null;
  country: string | null;
  divisions: RaceDivision[];
  resultSource: RaceResultSource;
  archivedAt: string | null;
}

export interface StaffRaceInput {
  name: string;
  date: string;
  timezone: string;
  location: string;
  venue: string;
  country: string;
  divisions: RaceDivision[];
  resultSource: RaceResultSource;
}
