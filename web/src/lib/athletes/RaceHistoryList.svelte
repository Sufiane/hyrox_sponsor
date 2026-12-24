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
  <p class="border-2 border-dashed border-slate-400 bg-white p-4 text-sm text-slate-700">No races listed yet.</p>
{:else}
  <ul class="flex flex-col gap-3">
    {#each entries as entry (`${entry.raceId}:${entry.division}`)}
      <li
        class="group border-2 border-slate-900 bg-white p-4 transition-transform duration-150 motion-safe:hover:-translate-y-0.5"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <span class="flex min-w-0 flex-col gap-0.5">
            <a
              class="text-lg font-bold text-slate-900 underline decoration-volt decoration-4 underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              href={raceHref(entry)}>{entry.raceName}</a
            >
            <span class="text-sm text-slate-700">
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
                <span class="bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-800">No result yet</span>
              {/if}
            {:else}
              <span class="text-2xl leading-none font-black tabular-nums text-slate-900"
                >{formatFinishTime(entry.result.finishTimeSeconds)}</span
              >
              {#if entry.result.verified}
                <span class="bg-green-800 px-2 py-0.5 text-xs font-bold text-white">Verified</span>
              {:else}
                <span class="bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-900">Unverified</span>
              {/if}
            {/if}
          </span>
        </div>
      </li>
    {/each}
  </ul>
{/if}

{#if truncated}
  <p class="mt-3 text-sm text-slate-700">Showing the {entries.length} most recent races</p>
{/if}
