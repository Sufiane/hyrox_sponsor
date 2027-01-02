<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffRaceForm from '../../../lib/staff/StaffRaceForm.svelte';
  import StaffRaceList from '../../../lib/staff/StaffRaceList.svelte';
  import StaffStateMessage from '../../../lib/staff/kit/StaffStateMessage.svelte';
  import { authedStaffRaceApi } from '../../../lib/staff/authed-staff-race-api.ts';
  import { staffRaceErrorMessage } from '../../../lib/staff/staff-race-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import {
    BANNER_SUCCESS_CLASS,
    BANNER_WARN_CLASS,
    PRIMARY_BUTTON_CLASS,
    STAFF_PAGE_CLASS,
  } from '../../../lib/ui/ui-classes.ts';
  import type { ApiResult } from '../../../lib/results/api-result.ts';
  import type { StaffRace } from '../../../lib/staff/staff-race-types.ts';

  const api = authedStaffRaceApi();

  type LoadStatus = 'loading' | 'loaded' | 'error';

  let races = $state<StaffRace[] | null>(null);
  let includeArchived = $state(false);
  let loadError = $state<string | null>(null);
  let loadStatus = $state<LoadStatus>('loading');
  let creating = $state(false);
  let editing = $state<StaffRace | null>(null);
  let busyId = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let warning = $state<string | null>(null);

  let latestRequest = 0;

  async function loadRaces(): Promise<void> {
    latestRequest += 1;

    const request = latestRequest;

    loadError = null;

    if (races == null) {
      loadStatus = 'loading';
    }

    try {
      const result = await api.list(includeArchived);

      if (request !== latestRequest) {
        return;
      }

      if (result.ok) {
        races = result.value;
        loadStatus = 'loaded';
      } else {
        loadError = staffRaceErrorMessage(result.code, result.status);
        loadStatus = 'error';
      }
    } catch {
      if (request !== latestRequest) {
        return;
      }

      loadError = staffRaceErrorMessage('request_failed');
      loadStatus = 'error';
    }
  }

  function closeForms(): void {
    creating = false;
    editing = null;
  }

  function handleSaved(): void {
    notice = editing == null ? 'Race created.' : 'Race updated.';
    warning = null;
    closeForms();
    void loadRaces();
  }

  function handleStale(message: string): void {
    notice = null;
    warning = `${message} The list was refreshed.`;
    closeForms();
    void loadRaces();
  }

  async function runAction(
    race: StaffRace,
    action: (raceId: string) => Promise<ApiResult<undefined>>,
    done: string,
  ): Promise<void> {
    busyId = race.id;
    notice = null;
    warning = null;

    try {
      const result = await action(race.id);

      if (result.ok) {
        notice = done;
      } else {
        warning = `${staffRaceErrorMessage(result.code, result.status)} The list was refreshed.`;
      }

      await loadRaces();
    } catch {
      warning = staffRaceErrorMessage('request_failed');
    } finally {
      busyId = null;
    }
  }

  function handleToggleArchived(): void {
    void loadRaces();
  }

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      untrack(() => void loadRaces());
    }
  });
</script>

<svelte:head>
  <title>Races</title>
</svelte:head>

<StaffAuthGate session={staffSession} {goto}>
  <div class={STAFF_PAGE_CLASS}>
    <PageHeader eyebrow="Staff" title="Races" subtitle="The race catalogue athletes can log entries against." />

    <div role="status" class="empty:hidden">
      {#if warning != null}
        <p class={BANNER_WARN_CLASS}>{warning}</p>
      {:else if notice != null}
        <p class={BANNER_SUCCESS_CLASS}>{notice}</p>
      {/if}
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <label class="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" bind:checked={includeArchived} onchange={handleToggleArchived} />
        Show archived
      </label>
      {#if !creating && editing == null}
        <button
          type="button"
          class={PRIMARY_BUTTON_CLASS}
          onclick={() => {
            notice = null;
            creating = true;
          }}
        >
          New race
        </button>
      {/if}
    </div>

    {#if creating}
      <StaffRaceForm {api} onSaved={handleSaved} onCancel={closeForms} onStale={handleStale} />
    {:else if editing != null}
      {#key editing.id}
        <StaffRaceForm {api} race={editing} onSaved={handleSaved} onCancel={closeForms} onStale={handleStale} />
      {/key}
    {/if}

    {#if loadError != null}
      <StaffStateMessage variant="error" message={loadError} onRetry={() => void loadRaces()} />
    {:else if loadStatus === 'loading'}
      <StaffStateMessage variant="loading" message="Loading races..." />
    {:else if races != null}
      <StaffRaceList
        {races}
        {busyId}
        onEdit={(race) => {
          notice = null;
          editing = race;
        }}
        onArchive={(race) => void runAction(race, api.archive, 'Race archived.')}
        onUnarchive={(race) => void runAction(race, api.unarchive, 'Race unarchived.')}
      />
    {/if}
  </div>
</StaffAuthGate>
