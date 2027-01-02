export const RACE_RESULT_SOURCE = {
  MANUAL_PROOF: 'MANUAL_PROOF',
  OFFICIAL_IMPORT: 'OFFICIAL_IMPORT',
} as const;

export type RaceResultSourceCode = (typeof RACE_RESULT_SOURCE)[keyof typeof RACE_RESULT_SOURCE];
