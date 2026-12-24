<script lang="ts">
  import { goto } from '$app/navigation';
  import { SECONDARY_BUTTON_CLASS } from '../../../lib/auth/auth-classes.ts';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffMediaViewer from '../../../lib/staff/StaffMediaViewer.svelte';
  import StaffProofQueue from '../../../lib/staff/StaffProofQueue.svelte';
  import StaffReviewActions from '../../../lib/staff/StaffReviewActions.svelte';
  import { authedStaffProofApi } from '../../../lib/staff/authed-staff-proof-api.ts';
  import { staffProofErrorMessage } from '../../../lib/staff/staff-proof-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import { EYEBROW_DARK_CLASS, PAGE_TITLE_CLASS } from '../../../lib/ui/ui-classes.ts';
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

  async function logout(): Promise<void> {
    await staffSession.logout();
    await goto('/staff/login');
  }

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      void loadQueue();
    }
  });
</script>

<svelte:head>
  <title>Proof review</title>
</svelte:head>

<StaffAuthGate session={staffSession} {goto}>
  <main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <header class="flex flex-wrap items-start justify-between gap-2">
      <div class="flex flex-col gap-1">
        <p class={EYEBROW_DARK_CLASS}>Staff</p>
        <h1 class={PAGE_TITLE_CLASS}>Proof review queue</h1>
        <p class="max-w-md text-sm text-ink-soft">Sponsorship proofs awaiting review, oldest first.</p>
        <a class="text-sm text-ink underline" href="/staff/blocked-payouts">Blocked payouts</a>
      </div>
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={logout}>Log out</button>
    </header>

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
  </main>
</StaffAuthGate>
