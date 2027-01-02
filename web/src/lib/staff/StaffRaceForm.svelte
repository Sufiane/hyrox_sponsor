<script lang="ts">
  import { untrack } from 'svelte';
  import { COUNTRY_CODES } from '@hyrox-sponsor/shared/country';
  import {
    ERROR_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
    STAFF_PANEL_CLASS,
  } from '../ui/ui-classes.ts';
  import { buildPatch, divisionLabel, EMPTY_INPUT, raceToInput, toPayload } from './staff-race-form.ts';
  import { staffRaceErrorMessage, STAFF_RACE_STALE_CODES } from './staff-race-errors.ts';
  import { RACE_DIVISIONS } from './staff-race-types.ts';
  import type { StaffRaceApi } from './staff-race-api.ts';
  import type { RaceDivision, RaceResultSource, StaffRace, StaffRaceInput } from './staff-race-types.ts';

  interface Props {
    api: StaffRaceApi;
    race?: StaffRace;
    onSaved: () => void;
    onCancel: () => void;
    onStale: (message: string) => void;
  }

  let { api, race, onSaved, onCancel, onStale }: Props = $props();

  const uid = $props.id();
  const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const countries = COUNTRY_CODES.map((code) => ({ code, name: countryNames.of(code) ?? code })).sort((left, right) =>
    left.name.localeCompare(right.name),
  );

  const original: StaffRaceInput = untrack(() => (race == null ? EMPTY_INPUT : raceToInput(race)));

  let name = $state(original.name);
  let date = $state(original.date);
  let timezone = $state(original.timezone);
  let location = $state(original.location);
  let venue = $state(original.venue);
  let country = $state(original.country);
  let divisions = $state<RaceDivision[]>([...original.divisions]);
  let resultSource = $state<RaceResultSource>(original.resultSource);
  let busy = $state(false);
  let error = $state<string | null>(null);

  const isCreate = untrack(() => race == null);
  const requireVenue = isCreate || original.venue !== '';
  const requireCountry = isCreate || original.country !== '';
  const requireDivisions = isCreate || original.divisions.length > 0;

  let divisionsMissing = $derived(requireDivisions && divisions.length === 0);

  function currentInput(): StaffRaceInput {
    return { name, date, timezone, location, venue, country, divisions, resultSource };
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (divisionsMissing) {
      error = 'Pick at least one division.';

      return;
    }

    busy = true;
    error = null;

    try {
      const result =
        race == null
          ? await api.create(toPayload(currentInput()))
          : await api.update(race.id, buildPatch(original, currentInput()));

      if (result.ok) {
        onSaved();
      } else if (STAFF_RACE_STALE_CODES.has(result.code)) {
        onStale(staffRaceErrorMessage(result.code, result.status));
      } else {
        error = staffRaceErrorMessage(result.code, result.status);
      }
    } catch {
      error = staffRaceErrorMessage('request_failed');
    } finally {
      busy = false;
    }
  }
</script>

<form
  class={`${STAFF_PANEL_CLASS} flex flex-col gap-4`}
  onsubmit={submit}
  aria-label={race == null ? 'Create race' : `Edit ${race.name}`}
>
  <h2 class="text-base font-semibold">{race == null ? 'New race' : `Edit ${race.name}`}</h2>

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-name`}>Name</label>
      <input id={`${uid}-name`} class={INPUT_CLASS} bind:value={name} required maxlength="120" />
    </div>
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-date`}>Start (UTC, not local time)</label>
      <input id={`${uid}-date`} type="datetime-local" class={INPUT_CLASS} bind:value={date} required />
    </div>
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-timezone`}>Timezone</label>
      <input
        id={`${uid}-timezone`}
        class={INPUT_CLASS}
        bind:value={timezone}
        required
        placeholder="Europe/London"
        aria-describedby={`${uid}-timezone-hint`}
      />
      <span id={`${uid}-timezone-hint`} class={HINT_CLASS}>IANA name, for example Europe/London.</span>
    </div>
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-country`}>Country</label>
      <select id={`${uid}-country`} class={INPUT_CLASS} bind:value={country} required={requireCountry}>
        <option value="" disabled>Select a country</option>
        {#each countries as entry (entry.code)}
          <option value={entry.code}>{entry.name}</option>
        {/each}
      </select>
    </div>
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-location`}>Location</label>
      <input id={`${uid}-location`} class={INPUT_CLASS} bind:value={location} required maxlength="120" />
    </div>
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-venue`}>Venue</label>
      <input id={`${uid}-venue`} class={INPUT_CLASS} bind:value={venue} required={requireVenue} maxlength="120" />
    </div>
    <div class="flex flex-col gap-1">
      <label class={LABEL_CLASS} for={`${uid}-source`}>Result source</label>
      <select id={`${uid}-source`} class={INPUT_CLASS} bind:value={resultSource}>
        <option value="MANUAL_PROOF">Manual proof</option>
        <option value="OFFICIAL_IMPORT">Official import</option>
      </select>
    </div>
  </div>

  <fieldset class="flex flex-col gap-2">
    <legend class={LABEL_CLASS}>Divisions</legend>
    <div class="grid gap-2 sm:grid-cols-3">
      {#each RACE_DIVISIONS as code (code)}
        <label class="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" value={code} bind:group={divisions} />
          {divisionLabel(code)}
        </label>
      {/each}
    </div>
  </fieldset>

  {#if error != null}
    <p role="alert" class={ERROR_CLASS}>{error}</p>
  {/if}

  <div class="flex gap-2">
    <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={busy}>
      {busy ? 'Saving...' : race == null ? 'Create race' : 'Save changes'}
    </button>
    <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={onCancel} disabled={busy}>Cancel</button>
  </div>
</form>
