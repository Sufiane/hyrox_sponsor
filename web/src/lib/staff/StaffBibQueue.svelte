<script lang="ts">
  import { divisionLabel } from '../results/division-label.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { INPUT_CLASS, LABEL_CLASS, STAFF_ROW_CLASS, STAFF_ROW_SELECTED_CLASS } from '../ui/ui-classes.ts';
  import StaffFilterBar from './kit/StaffFilterBar.svelte';
  import StaffStat from './kit/StaffStat.svelte';
  import { handleRowArrowKeys } from './kit/staff-row-keys.ts';
  import { divisionOptions, filterQueue } from './staff-queue-filter.ts';
  import { waitingDuration } from './staff-waiting.ts';
  import type { StaffBibItem } from './staff-bib-types.ts';

  interface Props {
    items: StaffBibItem[];
    pendingTotal: number;
    selectedId: string | null;
    onSelect: (raceEntryId: string) => void;
    now?: Date;
  }

  let { items, pendingTotal, selectedId, onSelect, now = new Date() }: Props = $props();

  const divisionId = $props.id();

  let query = $state('');
  let division = $state('');

  let visible = $derived(filterQueue(items, query, division));
  let divisions = $derived(divisionOptions(items));
  let filterActive = $derived(division !== '');

  function clear(): void {
    query = '';
    division = '';
  }
</script>

{#if items.length === 0}
  <p role="status" class="max-w-md text-sm text-ink-soft">No bib numbers awaiting review.</p>
{:else}
  <div class="flex flex-col gap-3">
    <StaffFilterBar
      {query}
      onQuery={(value) => (query = value)}
      searchLabel="Search race or athlete"
      {filterActive}
      onClear={clear}
      countLabel={`Showing ${visible.length} of ${pendingTotal} awaiting review`}
    >
      {#snippet filters()}
        <div class="flex flex-col gap-1">
          <label for={divisionId} class={LABEL_CLASS}>Division</label>
          <select id={divisionId} class={INPUT_CLASS} bind:value={division}>
            <option value="">All divisions</option>
            {#each divisions as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
        </div>
      {/snippet}
    </StaffFilterBar>

    {#if visible.length === 0}
      <p role="status" class="text-sm text-ink-soft">No entries match these filters.</p>
    {:else}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ul class="flex flex-col gap-2" onkeydown={handleRowArrowKeys}>
        {#each visible as item (item.raceEntryId)}
          {@const isSelected = item.raceEntryId === selectedId}
          <li>
            <button
              type="button"
              aria-current={isSelected ? 'true' : undefined}
              onclick={() => onSelect(item.raceEntryId)}
              class={isSelected ? STAFF_ROW_SELECTED_CLASS : STAFF_ROW_CLASS}
            >
              <span class="font-medium">{item.athleteName}</span>
              <span class="text-sm text-ink-soft">{item.raceName}, {formatRaceDate(item.raceDate, 'UTC')}</span>
              <dl class="mt-1 grid grid-cols-3 gap-2">
                <StaffStat label="Bib number" value={item.bibNumber ?? 'None'} />
                <StaffStat label="Division" value={divisionLabel(item.division)} />
                <StaffStat label="Waiting" value={waitingDuration(item.submittedAt, now)} />
              </dl>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}
