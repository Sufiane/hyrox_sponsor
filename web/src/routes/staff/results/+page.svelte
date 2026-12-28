<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import StaffResultQueue from '../../../lib/staff/StaffResultQueue.svelte';
  import StaffResultReview from '../../../lib/staff/StaffResultReview.svelte';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffSplitView from '../../../lib/staff/kit/StaffSplitView.svelte';
  import StaffStateMessage from '../../../lib/staff/kit/StaffStateMessage.svelte';
  import { readSelected, selectedHref } from '../../../lib/staff/kit/staff-selection.ts';
  import { authedStaffResultApi } from '../../../lib/staff/authed-staff-result-api.ts';
  import { staffResultErrorMessage } from '../../../lib/staff/staff-result-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import { BANNER_SUCCESS_CLASS, BANNER_WARN_CLASS, STAFF_PAGE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import type { StaffResultItem } from '../../../lib/staff/staff-result-types.ts';

  const api = authedStaffResultApi();

  type LoadStatus = 'loading' | 'loaded' | 'error';

  let items = $state<StaffResultItem[] | null>(null);
  let pendingTotal = $state(0);
  let selectedId = $state<string | null>(readSelected(page.url));
  let loadError = $state<string | null>(null);
  let loadStatus = $state<LoadStatus>('loading');
  let reviewNotice = $state<string | null>(null);
  let staleMessage = $state<string | null>(null);

  let queueItems = $derived(items ?? []);
  let selected = $derived(items?.find((entry) => entry.raceResultId === selectedId) ?? null);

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
        loadError = staffResultErrorMessage(result.code, result.status);
        loadStatus = 'error';
      }
    } catch {
      loadError = staffResultErrorMessage('request_failed');
      loadStatus = 'error';
    }
  }

  function select(raceResultId: string | null): void {
    selectedId = raceResultId;
    void goto(selectedHref(page.url, raceResultId), { replace: true, reset: false });
  }

  function handleSelect(raceResultId: string): void {
    reviewNotice = null;
    staleMessage = null;
    select(raceResultId);
  }

  function handleReviewed(outcome: 'approved' | 'rejected'): void {
    reviewNotice = outcome === 'approved' ? 'Result approved.' : 'Result rejected.';
    staleMessage = null;
    select(null);
    void loadQueue();
  }

  function handleStale(code: string): void {
    reviewNotice = null;
    staleMessage = staffResultErrorMessage(code);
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
  <title>Result review</title>
</svelte:head>

<StaffAuthGate session={staffSession} {goto}>
  <div class={STAFF_PAGE_CLASS}>
    <PageHeader
      eyebrow="Staff"
      title="Race result review queue"
      subtitle="Finish times and photos awaiting review, oldest first."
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
      <StaffStateMessage variant="loading" message="Loading race results..." />
    {:else if items != null}
      <StaffSplitView
        hasSelection={selected != null}
        selectionKey={selected?.raceResultId ?? null}
        listLabel="Result review queue"
        detailLabel="Result review"
        onBack={() => select(null)}
      >
        {#snippet list()}
          <StaffResultQueue
            items={queueItems}
            {pendingTotal}
            selectedId={selected?.raceResultId ?? null}
            onSelect={handleSelect}
          />
        {/snippet}
        {#snippet detail()}
          {#if selected != null}
            {#key `${selected.raceResultId}:${selected.submittedAt}`}
              <StaffResultReview item={selected} {api} onReviewed={handleReviewed} onStale={handleStale} />
            {/key}
          {/if}
        {/snippet}
      </StaffSplitView>
    {/if}
  </div>
</StaffAuthGate>
