<script lang="ts">
  import { STAFF_PAGE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { SECONDARY_BUTTON_CLASS } from '../../../lib/auth/auth-classes.ts';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffMediaViewer from '../../../lib/staff/StaffMediaViewer.svelte';
  import StaffProofQueue from '../../../lib/staff/StaffProofQueue.svelte';
  import StaffReviewActions from '../../../lib/staff/StaffReviewActions.svelte';
  import { authedStaffProofApi } from '../../../lib/staff/authed-staff-proof-api.ts';
  import { staffProofErrorMessage } from '../../../lib/staff/staff-proof-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import type { StaffProofItem } from '../../../lib/staff/staff-proof-types.ts';

  const api = authedStaffProofApi();

  type LoadStatus = 'loading' | 'loaded' | 'error';

  let items = $state<StaffProofItem[] | null>(null);
  let pendingTotal = $state(0);
  let selected = $state<StaffProofItem | null>(null);
  let loadError = $state<string | null>(null);
  let loadStatus = $state<LoadStatus>('loading');
  let reviewNotice = $state<string | null>(null);
  let staleMessage = $state<string | null>(null);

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
        selected = items.find((queueItem) => queueItem.auctionId === selected?.auctionId) ?? null;
        loadStatus = 'loaded';
      } else {
        loadError = staffProofErrorMessage(result.code, result.status);
        loadStatus = 'error';
      }
    } catch {
      loadError = staffProofErrorMessage('request_failed');
      loadStatus = 'error';
    }
  }

  function selectById(auctionId: string): void {
    reviewNotice = null;
    staleMessage = null;
    selected = items?.find((queueItem) => queueItem.auctionId === auctionId) ?? null;
  }

  function handleReviewed(outcome: 'approved' | 'rejected'): void {
    reviewNotice = outcome === 'approved' ? 'Approved.' : 'Rejected.';
    staleMessage = null;
    selected = null;
    void loadQueue();
  }

  function handleStale(code: string): void {
    reviewNotice = null;
    staleMessage = staffProofErrorMessage(code);
    selected = null;
    void loadQueue();
  }

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      untrack(() => void loadQueue());
    }
  });
</script>

<svelte:head>
  <title>Proof review</title>
</svelte:head>

<StaffAuthGate session={staffSession} {goto}>
  <div class={STAFF_PAGE_CLASS}>
    <PageHeader
      eyebrow="Staff"
      title="Proof review queue"
      subtitle="Sponsorship proofs awaiting review, oldest first."
    />

    {#if loadError != null}
      <p role="alert" class="text-sm text-danger">{loadError}</p>
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={() => void loadQueue()}>Retry</button>
    {:else if loadStatus === 'loading'}
      <p role="status" class="text-sm text-ink-soft">Loading staff proof queue...</p>
    {:else if items != null}
      <StaffProofQueue {items} {pendingTotal} selectedAuctionId={selected?.auctionId ?? null} onSelect={selectById} />

      {#if staleMessage != null}
        <p role="alert" class="text-sm text-danger">{staleMessage}</p>
      {/if}

      {#if reviewNotice != null}
        <p role="status" class="text-sm text-ink-soft">{reviewNotice}</p>
      {/if}

      {#if selected != null}
        {#key `${selected.auctionId}:${selected.mediaKey}`}
          <section class="flex flex-col gap-4">
            <StaffMediaViewer item={selected} {api} />
            <StaffReviewActions item={selected} {api} onReviewed={handleReviewed} onStale={handleStale} />
          </section>
        {/key}
      {/if}
    {/if}
  </div>
</StaffAuthGate>
