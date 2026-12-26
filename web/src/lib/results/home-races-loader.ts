import type { ResultsApi } from './results-api.ts';
import type { PublicRaceListItem } from './results-types.ts';

export interface HomeRacesData {
  upcomingRaces: PublicRaceListItem[];
}

const UPCOMING_LIMIT = 3;

const DAY_MS = 86_400_000;

export async function loadHomeRaces(api: ResultsApi, now: number): Promise<HomeRacesData> {
  const startOfToday = now - (now % DAY_MS);

  try {
    const result = await api.listRaces();

    if (!result.ok) {
      return { upcomingRaces: [] };
    }

    const upcomingRaces = result.value.items
      .filter((race) => new Date(race.date).getTime() >= startOfToday)
      .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
      .slice(0, UPCOMING_LIMIT);

    return { upcomingRaces };
  } catch {
    return { upcomingRaces: [] };
  }
}
