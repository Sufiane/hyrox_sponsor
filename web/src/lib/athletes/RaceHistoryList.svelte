<script lang="ts">
  import { divisionLabel } from '../results/division-label.ts';
  import { formatFinishTime } from '../results/format-finish-time.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import type { ProfileEntry } from './athlete-profile-api.ts';

  interface Props {
    entries: ProfileEntry[];
    truncated: boolean;
    now?: Date;
  }

  let { entries, truncated, now = new Date() }: Props = $props();

  function raceHref(entry: ProfileEntry): string {
    return `/results/${encodeURIComponent(entry.raceId)}?division=${encodeURIComponent(entry.division)}`;
  }

  function isUpcoming(entry: ProfileEntry): boolean {
    return entry.result == null && new Date(entry.date).getTime() > now.getTime();
  }
</script>

{#if entries.length === 0}
  <p class="border-2 border-dashed border-line-strong bg-surface p-4 text-sm text-ink-soft">No races listed yet.</p>
{:else}
  <ul class="flex flex-col gap-3">
    {#each entries as entry (`${entry.raceId}:${entry.division}`)}
      <li
        class="group border-2 border-ink bg-surface p-4 transition-transform duration-150 motion-safe:hover:-translate-y-0.5"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <span class="flex min-w-0 flex-col gap-0.5">
            <a
              class="text-lg font-bold text-ink underline decoration-volt decoration-4 underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"
              href={raceHref(entry)}>{entry.raceName}</a
            >
            <span class="text-sm text-ink-soft">
              {entry.location} &middot; {formatRaceDate(entry.date, entry.timezone)} &middot; {divisionLabel(
                entry.division,
              )}
            </span>
          </span>
          <span class="flex flex-col items-end gap-1">
            {#if entry.result == null}
              {#if isUpcoming(entry)}
                <span class="bg-volt px-2 py-0.5 text-xs font-black tracking-wide text-pitch uppercase">Upcoming</span>
              {:else}
                <span class="bg-line px-2 py-0.5 text-xs font-bold text-ink">No result yet</span>
              {/if}
            {:else}
              <span class="text-2xl leading-none font-black tabular-nums text-ink"
                >{formatFinishTime(entry.result.finishTimeSeconds)}</span
              >
              {#if entry.result.verified}
                <span class="bg-success-strong px-2 py-0.5 text-xs font-bold text-white">Verified</span>
              {:else}
                <span class="bg-alert-bg px-2 py-0.5 text-xs font-bold text-ink">Unverified</span>
              {/if}
            {/if}
          </span>
        </div>
      </li>
    {/each}
  </ul>
{/if}

{#if truncated}
  <p class="mt-3 text-sm text-ink-soft">Showing the {entries.length} most recent races</p>
{/if}
