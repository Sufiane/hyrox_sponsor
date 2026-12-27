<script lang="ts">
  import { tick } from 'svelte';
  import {
    BANNER_DANGER_CLASS,
    ERROR_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import type { ApiResult } from '../results/api-result.ts';
  import { divisionLabel } from '../results/division-label.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { DIVISION_CODES } from '../results/results-types.ts';
  import type { PublicRaceListItem } from '../results/results-types.ts';
  import CataloguePicker from './CataloguePicker.svelte';
  import { entryErrorMessage } from './entry-errors.ts';
  import type { LoggedEntry, LogEntryInput } from './entry-types.ts';
  import { FIELD_ORDER, validateLogEntry } from './log-entry-validation.ts';
  import type { FieldErrors, LogEntryField } from './log-entry-validation.ts';
  import { fromRaceInstant, toRaceInstant } from './race-instant.ts';
  import { COMMON_TIMEZONES, defaultTimezone } from './timezone-options.ts';

  interface Props {
    races: PublicRaceListItem[];
    hasMore: boolean;
    catalogueLoading: boolean;
    catalogueError: string | null;
    onloadmore: () => void;
    onretry: () => void;
    submitEntry: (input: LogEntryInput) => Promise<ApiResult<LoggedEntry>>;
    onlogged: (raceEntryId: string) => void;
  }

  let { races, hasMore, catalogueLoading, catalogueError, onloadmore, onretry, submitEntry, onlogged }: Props =
    $props();

  const DEFAULT_START_TIME = '08:00';
  const FIELD_CLASS = `${INPUT_CLASS} min-h-11`;

  let manual = $state(false);
  let selected = $state<PublicRaceListItem | null>(null);
  let name = $state('');
  let location = $state('');
  let date = $state('');
  let time = $state(DEFAULT_START_TIME);
  let timezone = $state(defaultTimezone());
  let division = $state('');
  let errors = $state<FieldErrors>({});
  let serverError = $state<string | null>(null);
  let pending = $state(false);

  const showManualFields = $derived(manual || (selected == null && races.length === 0 && !catalogueLoading));
  const source = $derived(showManualFields ? 'manual' : selected == null ? 'none' : 'catalogue');

  function currentValues(): Parameters<typeof validateLogEntry>[0] {
    return { source, name, location, date, time, timezone, division };
  }

  function choose(race: PublicRaceListItem): void {
    selected = race;
    serverError = null;
    errors = { ...errors, race: undefined };
  }

  function editDetails(): void {
    if (selected == null) {
      return;
    }

    const local = fromRaceInstant(selected.date, selected.timezone);

    name = selected.name;
    location = selected.location;
    date = local.date;
    time = local.time;
    timezone = selected.timezone;
    selected = null;
    manual = true;
  }

  function showManual(): void {
    selected = null;
    manual = true;
  }

  function showCatalogue(): void {
    manual = false;
  }

  async function focusFirstInvalid(found: FieldErrors): Promise<void> {
    const first = FIELD_ORDER.find((field) => found[field] != null);

    await tick();

    if (first != null) {
      document.getElementById(fieldId(first))?.focus();
    }
  }

  function fieldId(field: LogEntryField): string {
    return `log-entry-${field}`;
  }

  function buildInput(): LogEntryInput | null {
    if (source === 'catalogue' && selected != null) {
      return {
        name: selected.name,
        location: selected.location,
        date: selected.date,
        timezone: selected.timezone,
        division,
      };
    }

    const instant = toRaceInstant({ date, time, timezone });

    return instant == null ? null : { name: name.trim(), location: location.trim(), date: instant, timezone, division };
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (pending) {
      return;
    }

    serverError = null;

    const found = validateLogEntry(currentValues());

    errors = found;

    if (Object.keys(found).length > 0) {
      await focusFirstInvalid(found);

      return;
    }

    const input = buildInput();

    if (input == null) {
      serverError = entryErrorMessage('validation_failed');

      return;
    }

    pending = true;

    try {
      const result = await submitEntry(input);

      if (result.ok) {
        onlogged(result.value.id);

        return;
      }

      serverError = entryErrorMessage(result.code, result.status);
    } catch {
      serverError = entryErrorMessage('request_failed');
    } finally {
      pending = false;
    }
  }

  function describedBy(field: LogEntryField, hintId?: string): string | undefined {
    const ids = [hintId, errors[field] == null ? null : `${fieldId(field)}-error`].filter((id) => id != null);

    return ids.length === 0 ? undefined : ids.join(' ');
  }
</script>

<form class="flex w-full max-w-md flex-col gap-6" novalidate onsubmit={handleSubmit}>
  {#if !showManualFields}
    <CataloguePicker
      {races}
      selectedId={selected?.id ?? null}
      onselect={choose}
      {hasMore}
      {onloadmore}
      loading={catalogueLoading}
      error={catalogueError}
      {onretry}
      invalidMessage={errors.race ?? null}
    />

    {#if selected != null}
      <section
        aria-label="Selected race"
        class="flex flex-col gap-1 rounded border border-line bg-surface-muted p-3 text-sm"
      >
        <p class="font-semibold">{selected.name}</p>
        <p class="text-ink-soft">
          {formatRaceDate(selected.date, selected.timezone)} &middot; {selected.location} &middot; {selected.timezone}
        </p>
        <button type="button" class="{SECONDARY_BUTTON_CLASS} mt-1 min-h-11 self-start px-4" onclick={editDetails}>
          Edit details
        </button>
      </section>
    {/if}

    <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11 self-start px-4" onclick={showManual}>
      My race isn't listed
    </button>
  {:else}
    {#if catalogueError != null}
      <div class="flex flex-col items-start gap-2">
        <p role="alert" class={ERROR_CLASS}>{catalogueError}</p>
        <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11 px-4" onclick={onretry}>Try again</button>
      </div>
    {/if}

    <fieldset class="flex flex-col gap-4">
      <legend class="{LABEL_CLASS} mb-3">Race details</legend>

      <div class="flex flex-col gap-1">
        <label for="log-entry-name" class={LABEL_CLASS}>Race name</label>
        <input
          id="log-entry-name"
          class={FIELD_CLASS}
          type="text"
          maxlength="120"
          autocomplete="off"
          aria-invalid={errors.name != null}
          aria-describedby={describedBy('name')}
          bind:value={name}
        />
        {#if errors.name != null}
          <p id="log-entry-name-error" class={ERROR_CLASS}>{errors.name}</p>
        {/if}
      </div>

      <div class="flex flex-col gap-1">
        <label for="log-entry-location" class={LABEL_CLASS}>Location</label>
        <input
          id="log-entry-location"
          class={FIELD_CLASS}
          type="text"
          maxlength="120"
          autocomplete="off"
          aria-invalid={errors.location != null}
          aria-describedby={describedBy('location', 'log-entry-location-hint')}
          bind:value={location}
        />
        <p id="log-entry-location-hint" class={HINT_CLASS}>City and country, for example Paris, France.</p>
        {#if errors.location != null}
          <p id="log-entry-location-error" class={ERROR_CLASS}>{errors.location}</p>
        {/if}
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div class="flex flex-col gap-1">
          <label for="log-entry-date" class={LABEL_CLASS}>Race date</label>
          <input
            id="log-entry-date"
            class={FIELD_CLASS}
            type="date"
            aria-invalid={errors.date != null}
            aria-describedby={describedBy('date')}
            bind:value={date}
          />
          {#if errors.date != null}
            <p id="log-entry-date-error" class={ERROR_CLASS}>{errors.date}</p>
          {/if}
        </div>
        <div class="flex flex-col gap-1">
          <label for="log-entry-time" class={LABEL_CLASS}>Start time</label>
          <input
            id="log-entry-time"
            class={FIELD_CLASS}
            type="time"
            aria-invalid={errors.time != null}
            aria-describedby={describedBy('time')}
            bind:value={time}
          />
          {#if errors.time != null}
            <p id="log-entry-time-error" class={ERROR_CLASS}>{errors.time}</p>
          {/if}
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <label for="log-entry-timezone" class={LABEL_CLASS}>Time zone</label>
        <input
          id="log-entry-timezone"
          class={FIELD_CLASS}
          type="text"
          list="log-entry-timezones"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-invalid={errors.timezone != null}
          aria-describedby={describedBy('timezone', 'log-entry-timezone-hint')}
          bind:value={timezone}
        />
        <datalist id="log-entry-timezones">
          {#each COMMON_TIMEZONES as zone (zone)}
            <option value={zone}></option>
          {/each}
        </datalist>
        <p id="log-entry-timezone-hint" class={HINT_CLASS}>
          Where the race takes place. Date and time are read in this zone.
        </p>
        {#if errors.timezone != null}
          <p id="log-entry-timezone-error" class={ERROR_CLASS}>{errors.timezone}</p>
        {/if}
      </div>
    </fieldset>

    {#if races.length > 0 || catalogueLoading}
      <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11 self-start px-4" onclick={showCatalogue}>
        Pick from the list instead
      </button>
    {/if}
  {/if}

  <div class="flex flex-col gap-1">
    <label for="log-entry-division" class={LABEL_CLASS}>Division</label>
    <select
      id="log-entry-division"
      class={FIELD_CLASS}
      aria-invalid={errors.division != null}
      aria-describedby={describedBy('division')}
      bind:value={division}
    >
      <option value="" disabled>Choose your division</option>
      {#each DIVISION_CODES as code (code)}
        <option value={code}>{divisionLabel(code)}</option>
      {/each}
    </select>
    {#if errors.division != null}
      <p id="log-entry-division-error" class={ERROR_CLASS}>{errors.division}</p>
    {/if}
  </div>

  <div role="alert">
    {#if serverError != null}
      <p class={BANNER_DANGER_CLASS}>{serverError}</p>
    {/if}
  </div>

  <button type="submit" class="{PRIMARY_BUTTON_CLASS} min-h-11" disabled={pending} aria-busy={pending}>
    {pending ? 'Adding race...' : 'Add race'}
  </button>
</form>
