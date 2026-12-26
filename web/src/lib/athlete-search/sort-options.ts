import type { AthleteSearchDir, AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';

export interface SortOption {
  value: AthleteSearchSort;
  label: string;
  dirLabels: Record<AthleteSearchDir, string>;
  requiresRace: boolean;
}

export const SORT_OPTIONS: readonly SortOption[] = [
  { value: 'name', label: 'Name', dirLabels: { asc: 'A to Z', desc: 'Z to A' }, requiresRace: false },
  {
    value: 'sponsored',
    label: 'Most sponsored',
    dirLabels: { asc: 'Least first', desc: 'Most first' },
    requiresRace: false,
  },
  {
    value: 'soonest',
    label: 'Soonest race',
    dirLabels: { asc: 'Soonest first', desc: 'Latest first' },
    requiresRace: false,
  },
  {
    value: 'trust',
    label: 'Trust score',
    dirLabels: { asc: 'Lowest first', desc: 'Highest first' },
    requiresRace: false,
  },
  {
    value: 'finish',
    label: 'Race finish position',
    dirLabels: { asc: 'Best first', desc: 'Worst first' },
    requiresRace: true,
  },
];

export function dirToggleLabel(sort: AthleteSearchSort, dir: AthleteSearchDir): string {
  const option = SORT_OPTIONS.find((candidate) => candidate.value === sort) ?? SORT_OPTIONS[0];
  const other: AthleteSearchDir = dir === 'asc' ? 'desc' : 'asc';

  return `${option.dirLabels[dir]}, switch to ${option.dirLabels[other]}`;
}
