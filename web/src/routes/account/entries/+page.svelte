<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import { EYEBROW_DARK_CLASS, PAGE_TITLE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import { authedConnectApi } from '../../../lib/connect/authed-connect-api.ts';
  import PayoutHoldsList from '../../../lib/connect/PayoutHoldsList.svelte';
  import { authedResultSubmitApi } from '../../../lib/results/authed-results-api.ts';
  import EntryList from '../../../lib/results/EntryList.svelte';
  import { resultErrorMessage } from '../../../lib/results/result-errors.ts';
  import type { OwnEntry } from '../../../lib/results/results-types.ts';

  const api = authedResultSubmitApi();
  const connectApi = authedConnectApi();

  let entries = $state<OwnEntry[] | null>(null);
  let loadError = $state<string | null>(null);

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
  <main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <header class="flex flex-col gap-1">
      <p class="text-sm"><a class="underline" href="/">Home</a></p>
      <p class={EYEBROW_DARK_CLASS}>Your account</p>
      <h1 class={PAGE_TITLE_CLASS}>My race entries</h1>
      <PayoutHoldsList api={connectApi} />
    </header>

    {#if loadError != null}
      <p role="alert" class="text-sm text-danger">{loadError}</p>
    {:else if entries == null}
      <p role="status" class="text-sm text-ink-soft">Loading your entries...</p>
    {:else}
      <EntryList {entries} />
    {/if}
  </main>
</AuthGate>
