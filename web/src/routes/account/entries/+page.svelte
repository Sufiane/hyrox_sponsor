<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import { authedConnectApi } from '../../../lib/connect/authed-connect-api.ts';
  import PayoutHoldsList from '../../../lib/connect/PayoutHoldsList.svelte';
  import { authedResultSubmitApi } from '../../../lib/results/authed-results-api.ts';
  import EntryList from '../../../lib/results/EntryList.svelte';
  import type { PayoutHoldKind, PayoutHoldsResponse } from '../../../lib/connect/connect-api.ts';
  import { resultErrorMessage } from '../../../lib/results/result-errors.ts';
  import type { OwnEntry } from '../../../lib/results/results-types.ts';
  import { PRIMARY_BUTTON_CLASS } from '../../../lib/ui/ui-classes.ts';

  const api = authedResultSubmitApi();
  const connectApi = authedConnectApi();

  let entries = $state<OwnEntry[] | null>(null);
  let loadError = $state<string | null>(null);
  let holdKinds = $state<Record<string, PayoutHoldKind> | null>(null);

  function recordHolds(response: PayoutHoldsResponse | null): void {
    holdKinds =
      response == null ? null : Object.fromEntries(response.holds.map((hold) => [hold.raceEntryId, hold.kind]));
  }

  async function loadEntries(): Promise<void> {
    loadError = null;

    try {
      const result = await api.listOwnEntries();

      if (result.ok) {
        entries = result.value.items;
      } else {
        loadError = resultErrorMessage(result.code, result.status);
      }
    } catch {
      loadError = resultErrorMessage('request_failed');
    }
  }

  $effect(() => {
    if (session.status === 'authenticated') {
      void loadEntries();
    }
  });
</script>

<svelte:head>
  <title>My race entries</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <PageHeader eyebrow="Your account" title="My race entries">
      {#if entries == null || entries.length > 0}
        <a
          class="{PRIMARY_BUTTON_CLASS} inline-flex min-h-11 w-fit items-center no-underline"
          href="/account/entries/new"
        >
          Add race
        </a>
      {/if}
      <PayoutHoldsList api={connectApi} onloaded={recordHolds} />
    </PageHeader>

    {#if loadError != null}
      <p role="alert" class="text-sm text-danger">{loadError}</p>
    {:else if entries == null}
      <p role="status" class="text-sm text-ink-soft">Loading your entries...</p>
    {:else}
      <EntryList {entries} {holdKinds} />
    {/if}
  </div>
</AuthGate>
