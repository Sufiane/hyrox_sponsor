import { divisionLabel } from '../results/division-label.ts';

interface Filterable {
  raceName: string;
  athleteName: string;
  division: string;
}

export interface DivisionOption {
  value: string;
  label: string;
}

export function filterQueue<T extends Filterable>(items: T[], query: string, division: string): T[] {
  const needle = query.trim().toLowerCase();

  return items.filter((item) => {
    if (division !== '' && item.division !== division) {
      return false;
    }

    return (
      needle === '' || item.raceName.toLowerCase().includes(needle) || item.athleteName.toLowerCase().includes(needle)
    );
  });
}

export function divisionOptions<T extends Filterable>(items: T[]): DivisionOption[] {
  const codes = [...new Set(items.map((item) => item.division))];

  return codes
    .map((code) => ({ value: code, label: divisionLabel(code) }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
