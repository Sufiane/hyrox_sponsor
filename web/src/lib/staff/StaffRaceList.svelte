<script lang="ts">
  const UTC_MINUTES_LENGTH = 16;

  function formatUtc(iso: string): string {
    return `${new Date(iso).toISOString().slice(0, UTC_MINUTES_LENGTH).replace('T', ' ')} UTC`;
  }

  import {
    BADGE_BASE_CLASS,
    BADGE_NEUTRAL_CLASS,
    SECONDARY_BUTTON_CLASS,
    TABLE_CELL_CLASS,
    TABLE_HEAD_CLASS,
  } from '../ui/ui-classes.ts';
  import StaffStateMessage from './kit/StaffStateMessage.svelte';
  import type { StaffRace } from './staff-race-types.ts';

  interface Props {
    races: StaffRace[];
    busyId: string | null;
    onEdit: (race: StaffRace) => void;
    onArchive: (race: StaffRace) => void;
    onUnarchive: (race: StaffRace) => void;
  }

  let { races, busyId, onEdit, onArchive, onUnarchive }: Props = $props();
</script>

{#if races.length === 0}
  <StaffStateMessage variant="empty" message="No races yet." />
{:else}
  <div class="overflow-x-auto">
    <table class="w-full border-collapse text-sm">
      <caption class="sr-only">Races</caption>
      <thead>
        <tr class="border-b border-line">
          <th scope="col" class={TABLE_HEAD_CLASS}>Name</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Date</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Location</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Divisions</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Status</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#each races as race (race.id)}
          <tr class="border-b border-line">
            <th scope="row" class={`${TABLE_CELL_CLASS} text-left font-medium`}>{race.name}</th>
            <td class={TABLE_CELL_CLASS}>{formatUtc(race.date)}</td>
            <td class={TABLE_CELL_CLASS}>{race.location}{race.country == null ? '' : `, ${race.country}`}</td>
            <td class={TABLE_CELL_CLASS}>{race.divisions.length}</td>
            <td class={TABLE_CELL_CLASS}>
              <span class={`${BADGE_BASE_CLASS} ${BADGE_NEUTRAL_CLASS}`}>
                {race.archivedAt == null ? 'Active' : 'Archived'}
              </span>
            </td>
            <td class={TABLE_CELL_CLASS}>
              <div class="flex gap-2">
                {#if race.archivedAt == null}
                  <button
                    type="button"
                    class={SECONDARY_BUTTON_CLASS}
                    aria-label={`Edit ${race.name}`}
                    disabled={busyId != null}
                    onclick={() => onEdit(race)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    class={SECONDARY_BUTTON_CLASS}
                    aria-label={`Archive ${race.name}`}
                    disabled={busyId != null}
                    onclick={() => onArchive(race)}
                  >
                    Archive
                  </button>
                {:else}
                  <button
                    type="button"
                    class={SECONDARY_BUTTON_CLASS}
                    aria-label={`Unarchive ${race.name}`}
                    disabled={busyId != null}
                    onclick={() => onUnarchive(race)}
                  >
                    Unarchive
                  </button>
                {/if}
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
