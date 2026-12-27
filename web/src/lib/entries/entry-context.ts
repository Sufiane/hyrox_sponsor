import type { ResultSubmitApi } from '../results/result-submit-api.ts';
import type { OwnEntry } from '../results/results-types.ts';

export async function loadEntryContext(
  api: Pick<ResultSubmitApi, 'listOwnEntries'>,
  entryId: string | null,
): Promise<OwnEntry | null> {
  if (entryId == null || entryId === '') {
    return null;
  }

  try {
    const result = await api.listOwnEntries();

    if (!result.ok || !Array.isArray(result.value.items)) {
      return null;
    }

    return result.value.items.find((entry) => entry.raceEntryId === entryId) ?? null;
  } catch {
    return null;
  }
}
