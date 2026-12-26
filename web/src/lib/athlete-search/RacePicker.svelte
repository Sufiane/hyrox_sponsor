<script lang="ts">
  import { formatRaceDate } from '../results/format-race-date.ts';
  import type { PublicRaceListItem } from '../results/results-types.ts';
  import { INPUT_CLASS } from '../ui/ui-classes.ts';

  interface Props {
    races: PublicRaceListItem[];
    raceId: string | null;
    onchange: (raceId: string | null) => void;
  }

  let { races, raceId, onchange }: Props = $props();

  function optionLabel(race: PublicRaceListItem): string {
    return `${race.name} - ${formatRaceDate(race.date, race.timezone)}, ${race.location}`;
  }

  function onSelectChange(event: Event & { currentTarget: HTMLSelectElement }): void {
    const value = event.currentTarget.value;

    onchange(value === '' ? null : value);
  }
</script>

<div class="flex min-w-0 items-center gap-2">
  <label for="athlete-race" class="shrink-0 text-sm text-white/80">Race</label>
  <select
    id="athlete-race"
    name="raceId"
    class="{INPUT_CLASS} min-h-11 min-w-0 flex-1 sm:max-w-md"
    value={raceId ?? ''}
    onchange={onSelectChange}
  >
    <option value="">All races</option>
    {#each races as race (race.id)}
      <option value={race.id}>{optionLabel(race)}</option>
    {/each}
  </select>
</div>
