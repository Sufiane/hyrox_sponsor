<script lang="ts">
  import type { AthleteProfileSettings } from '@hyrox-sponsor/shared/athlete-profile';
  import { isCountryCode } from '@hyrox-sponsor/shared/country';
  import { onMount } from 'svelte';
  import {
    BANNER_DANGER_CLASS,
    BANNER_SUCCESS_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import {
    COUNTRY_HEADING,
    COUNTRY_HELPER,
    COUNTRY_LOADING,
    COUNTRY_LOAD_FAILED,
    COUNTRY_NOT_SET_LABEL,
    COUNTRY_PUBLIC_LABEL,
    COUNTRY_SAVED,
    COUNTRY_SELECT_LABEL,
    saveErrorMessage,
  } from './account-profile-copy.ts';
  import type { AccountProfileApi } from './account-profile-api.ts';
  import { countryOptions } from './country-options.ts';

  interface Props {
    api: AccountProfileApi;
  }

  let { api }: Props = $props();

  const options = countryOptions();

  let saved = $state<AthleteProfileSettings | null>(null);
  let country = $state('');
  let countryPublic = $state(false);
  let loading = $state(true);
  let loadFailed = $state(false);
  let saving = $state(false);
  let justSaved = $state(false);
  let errorCode = $state<string | null>(null);

  const dirty = $derived(
    saved != null && (country !== (saved.country ?? '') || (country !== '' && countryPublic !== saved.countryPublic)),
  );

  function apply(settings: AthleteProfileSettings): void {
    saved = settings;
    country = settings.country ?? '';
    countryPublic = settings.countryPublic;
  }

  async function load(): Promise<void> {
    loading = true;
    loadFailed = false;

    const result = await api.get().catch(() => null);

    if (result?.ok) {
      apply(result.value);
    } else {
      loadFailed = true;
    }

    loading = false;
  }

  function onCountryChange(): void {
    justSaved = false;

    if (country === '') {
      countryPublic = false;
    }
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (saved == null || saving || !dirty) {
      return;
    }

    const patch: Partial<AthleteProfileSettings> = {};

    if (country !== (saved.country ?? '')) {
      patch.country = country === '' ? null : country;
    }

    if (patch.country !== null && countryPublic !== saved.countryPublic) {
      patch.countryPublic = countryPublic;
    }

    saving = true;
    errorCode = null;
    justSaved = false;

    const result = await api.update(patch).catch(() => null);

    if (result?.ok) {
      apply(result.value);
      justSaved = true;
    } else {
      errorCode = result == null ? 'request_failed' : result.code;
    }

    saving = false;
  }

  onMount(() => {
    void load();
  });
</script>

<section class="flex flex-col gap-3" aria-labelledby="country-heading">
  <h2 id="country-heading" class="text-base font-medium">{COUNTRY_HEADING}</h2>

  {#if loading}
    <p role="status" class="text-sm text-ink-soft">{COUNTRY_LOADING}</p>
  {:else if loadFailed}
    <p role="alert" class={BANNER_DANGER_CLASS}>{COUNTRY_LOAD_FAILED}</p>
    <div>
      <button type="button" class={PRIMARY_BUTTON_CLASS} onclick={() => void load()}>Try again</button>
    </div>
  {:else}
    <form class="flex flex-col gap-3" aria-busy={saving} onsubmit={save}>
      <div class="flex flex-col gap-1">
        <label for="profile-country" class={LABEL_CLASS}>{COUNTRY_SELECT_LABEL}</label>
        <select
          id="profile-country"
          class="{INPUT_CLASS} min-h-11"
          bind:value={country}
          onchange={onCountryChange}
          aria-describedby="profile-country-hint"
        >
          <option value="">{COUNTRY_NOT_SET_LABEL}</option>
          {#each options as option (option.code)}
            <option value={option.code}>{option.name}</option>
          {/each}
        </select>
      </div>

      <label class="flex min-h-11 items-start gap-3 text-sm {country === '' ? 'text-ink-soft' : 'text-ink'}">
        <input
          type="checkbox"
          class="mt-0.5 size-5 shrink-0 accent-pitch"
          bind:checked={countryPublic}
          disabled={country === '' || !isCountryCode(country)}
          onchange={() => (justSaved = false)}
        />
        <span>{COUNTRY_PUBLIC_LABEL}</span>
      </label>

      <p id="profile-country-hint" class="{HINT_CLASS} max-w-prose">{COUNTRY_HELPER}</p>

      {#if errorCode != null}
        <p role="alert" class={BANNER_DANGER_CLASS}>{saveErrorMessage(errorCode)}</p>
      {/if}
      {#if justSaved}
        <p role="status" class={BANNER_SUCCESS_CLASS}>{COUNTRY_SAVED}</p>
      {/if}

      <div>
        <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={!dirty || saving}>
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
    </form>
  {/if}
</section>
