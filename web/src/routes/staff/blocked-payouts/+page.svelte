<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { SECONDARY_BUTTON_CLASS } from '../../../lib/auth/auth-classes.ts';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffBlockedPayoutList from '../../../lib/staff/StaffBlockedPayoutList.svelte';
  import { authedStaffBlockedPayoutApi } from '../../../lib/staff/authed-staff-blocked-payout-api.ts';
  import { staffBlockedPayoutErrorMessage } from '../../../lib/staff/staff-blocked-payout-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import { EYEBROW_DARK_CLASS, PAGE_TITLE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import type { StaffBlockedPayoutItem } from '../../../lib/staff/staff-blocked-payout-types.ts';

  const api = authedStaffBlockedPayoutApi();

  type LoadStatus = 'loading' | 'loaded' | 'error';

  let items = $state<StaffBlockedPayoutItem[] | null>(null);
  let total = $state(0);
  let loadError = $state<string | null>(null);
  let loadStatus = $state<LoadStatus>('loading');

  async function loadList(): Promise<void> {
    loadError = null;

    if (items == null) {
      loadStatus = 'loading';
    }

    try {
      const result = await api.listBlocked();

      if (result.ok) {
        items = result.value.items;
        total = result.value.total;
        loadStatus = 'loaded';
      } else {
        loadError = staffBlockedPayoutErrorMessage(result.code, result.status);
        loadStatus = 'error';
      }
    } catch {
      loadError = staffBlockedPayoutErrorMessage('request_failed');
      loadStatus = 'error';
    }
  }

  async function logout(): Promise<void> {
    await staffSession.logout();
    await goto('/staff/login');
  }

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      untrack(() => void loadList());
    }
  });
</script>

<svelte:head>
  <title>Blocked payouts</title>
</svelte:head>

<StaffAuthGate session={staffSession} {goto}>
  <main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <header class="flex flex-wrap items-start justify-between gap-2">
      <div class="flex flex-col gap-1">
        <p class={EYEBROW_DARK_CLASS}>Staff</p>
        <h1 class={PAGE_TITLE_CLASS}>Blocked payouts</h1>
        <p class="max-w-md text-sm text-ink-soft">Approved sponsorships that cannot be paid out yet, oldest first.</p>
        <a class="text-sm text-ink underline" href="/staff/proofs">Proof review queue</a>
      </div>
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={logout}>Log out</button>
    </header>

    {#if loadError != null}
      <p role="alert" class="text-sm text-danger">{loadError}</p>
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={() => void loadList()}>Retry</button>
    {:else if loadStatus === 'loading'}
      <p role="status" class="text-sm text-ink-soft">Loading blocked payouts...</p>
    {:else if items != null}
      <StaffBlockedPayoutList {items} {total} {api} onChanged={() => void loadList()} />
    {/if}
  </main>
</StaffAuthGate>
