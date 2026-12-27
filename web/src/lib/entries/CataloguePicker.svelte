<script lang="ts">
  import { CARD_CLASS, ERROR_CLASS, FOCUS_RING_CLASS, LABEL_CLASS, SECONDARY_BUTTON_CLASS } from '../ui/ui-classes.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import type { PublicRaceListItem } from '../results/results-types.ts';

  interface Props {
    races: PublicRaceListItem[];
    selectedId: string | null;
    onselect: (race: PublicRaceListItem) => void;
    hasMore: boolean;
    onloadmore: () => void;
    loading: boolean;
    error: string | null;
    onretry: () => void;
    invalidMessage?: string | null;
  }

  let {
    races,
    selectedId,
    onselect,
    hasMore,
    onloadmore,
    loading,
    error,
    onretry,
    invalidMessage = null,
  }: Props = $props();
</script>

<fieldset
  id="log-entry-race"
  tabindex="-1"
  class="flex min-w-0 flex-col gap-2 {FOCUS_RING_CLASS}"
  aria-describedby={invalidMessage == null ? undefined : 'log-entry-race-error'}
>
  <legend class={LABEL_CLASS}>Pick your race</legend>

  {#if error != null}
    <div class="flex flex-col items-start gap-2">
      <p role="alert" class={ERROR_CLASS}>{error}</p>
      <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11 px-4" onclick={onretry}>Try again</button>
    </div>
  {/if}

  {#if races.length === 0 && loading}
    <p role="status" class="text-sm text-ink-soft">Loading races...</p>
  {:else if races.length === 0 && error == null}
    <p class="text-sm text-ink-soft">No races to pick from yet. Add yours below.</p>
  {:else}
    <ul class="flex flex-col gap-2">
      {#each races as race (race.id)}
        <li>
          <label
            class="{CARD_CLASS} flex min-h-11 cursor-pointer items-start gap-3 has-[:checked]:border-2 has-[:checked]:border-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-volt-dark"
          >
            <input
              type="radio"
              name="catalogue-race"
              class="mt-1 size-5 shrink-0 accent-pitch"
              value={race.id}
              checked={selectedId === race.id}
              onchange={() => onselect(race)}
            />
            <span class="flex flex-col gap-0.5">
              <span class="font-semibold">{race.name}</span>
              <span class="text-sm text-ink-soft">
                {formatRaceDate(race.date, race.timezone)} &middot; {race.location}
              </span>
            </span>
          </label>
        </li>
      {/each}
    </ul>

    {#if hasMore}
      <button
        type="button"
        class="{SECONDARY_BUTTON_CLASS} min-h-11 self-start px-4"
        disabled={loading}
        aria-busy={loading}
        onclick={onloadmore}
      >
        {loading ? 'Loading...' : 'Load more races'}
      </button>
    {/if}
  {/if}

  {#if invalidMessage != null}
    <p id="log-entry-race-error" class={ERROR_CLASS}>{invalidMessage}</p>
  {/if}
</fieldset>
