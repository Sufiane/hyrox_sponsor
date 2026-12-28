<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import StaffBibQueue from '../../../lib/staff/StaffBibQueue.svelte';
  import StaffBibReview from '../../../lib/staff/StaffBibReview.svelte';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffSplitView from '../../../lib/staff/kit/StaffSplitView.svelte';
  import StaffStateMessage from '../../../lib/staff/kit/StaffStateMessage.svelte';
  import { readSelected, selectedHref } from '../../../lib/staff/kit/staff-selection.ts';
  import { authedStaffBibApi } from '../../../lib/staff/authed-staff-bib-api.ts';
  import { staffBibErrorMessage } from '../../../lib/staff/staff-bib-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import { BANNER_SUCCESS_CLASS, BANNER_WARN_CLASS, STAFF_PAGE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import type { StaffBibItem } from '../../../lib/staff/staff-bib-types.ts';

  const api = authedStaffBibApi();

  type LoadStatus = 'loading' | 'loaded' | 'error';

  let items = $state<StaffBibItem[] | null>(null);
  let pendingTotal = $state(0);
  let selectedId = $state<string | null>(readSelected(page.url));
  let loadError = $state<string | null>(null);
  let loadStatus = $state<LoadStatus>('loading');
  let reviewNotice = $state<string | null>(null);
  let staleMessage = $state<string | null>(null);

  let queueItems = $derived(items ?? []);
  let selected = $derived(items?.find((entry) => entry.raceEntryId === selectedId) ?? null);

  async function loadQueue(): Promise<void> {
    loadError = null;

    if (items == null) {
      loadStatus = 'loading';
    }

    try {
      const result = await api.listAwaitingReview();

      if (result.ok) {
        items = result.value.items;
        pendingTotal = result.value.pendingTotal;
        loadStatus = 'loaded';
      } else {
        loadError = staffBibErrorMessage(result.code, result.status);
        loadStatus = 'error';
      }
    } catch {
      loadError = staffBibErrorMessage('request_failed');
      loadStatus = 'error';
    }
  }

  function select(raceEntryId: string | null): void {
    selectedId = raceEntryId;
    void goto(selectedHref(page.url, raceEntryId), { replace: true, reset: false });
  }

  function handleSelect(raceEntryId: string): void {
    reviewNotice = null;
    staleMessage = null;
    select(raceEntryId);
  }

  function handleReviewed(outcome: 'approved' | 'rejected'): void {
    reviewNotice = outcome === 'approved' ? 'Bib approved.' : 'Bib rejected.';
    staleMessage = null;
    select(null);
    void loadQueue();
  }

  function handleStale(code: string): void {
    reviewNotice = null;
    staleMessage = staffBibErrorMessage(code);
    select(null);
    void loadQueue();
  }

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      untrack(() => void loadQueue());
    }
  });
</script>

<svelte:head>
  <title>Bib review</title>
</svelte:head>

<StaffAuthGate session={staffSession} {goto}>
  <div class={STAFF_PAGE_CLASS}>
    <PageHeader
      eyebrow="Staff"
      title="Bib review queue"
      subtitle="Bib number documents awaiting verification, oldest first."
    />

    <div role="status" class="empty:hidden">
      {#if staleMessage != null}
        <p class={BANNER_WARN_CLASS}>{staleMessage} The list was refreshed.</p>
      {:else if reviewNotice != null}
        <p class={BANNER_SUCCESS_CLASS}>{reviewNotice}</p>
      {/if}
    </div>

    {#if loadError != null}
      <StaffStateMessage variant="error" message={loadError} onRetry={() => void loadQueue()} />
    {:else if loadStatus === 'loading'}
      <StaffStateMessage variant="loading" message="Loading bib review queue..." />
    {:else if items != null}
      <StaffSplitView
        hasSelection={selected != null}
        selectionKey={selected?.raceEntryId ?? null}
        listLabel="Bib review queue"
        detailLabel="Bib review"
        onBack={() => select(null)}
      >
        {#snippet list()}
          <StaffBibQueue
            items={queueItems}
            {pendingTotal}
            selectedId={selected?.raceEntryId ?? null}
            onSelect={handleSelect}
          />
        {/snippet}
        {#snippet detail()}
          {#if selected != null}
            {#key `${selected.raceEntryId}:${selected.documentKey}`}
              <StaffBibReview item={selected} {api} onReviewed={handleReviewed} onStale={handleStale} />
            {/key}
          {/if}
        {/snippet}
      </StaffSplitView>
    {/if}
  </div>
</StaffAuthGate>
