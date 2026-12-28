<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { STAFF_PAGE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import StaffStateMessage from '../../../lib/staff/kit/StaffStateMessage.svelte';
  import StaffAuthGate from '../../../lib/staff/StaffAuthGate.svelte';
  import StaffBlockedPayoutList from '../../../lib/staff/StaffBlockedPayoutList.svelte';
  import { authedStaffBlockedPayoutApi } from '../../../lib/staff/authed-staff-blocked-payout-api.ts';
  import { staffBlockedPayoutErrorMessage } from '../../../lib/staff/staff-blocked-payout-errors.ts';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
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
  <div class={STAFF_PAGE_CLASS}>
    <PageHeader
      eyebrow="Staff"
      title="Blocked payouts"
      subtitle="Approved sponsorships that cannot be paid out yet, oldest first."
    />

    {#if loadError != null}
      <StaffStateMessage variant="error" message={loadError} onRetry={() => void loadList()} />
    {:else if loadStatus === 'loading'}
      <StaffStateMessage variant="loading" message="Loading blocked payouts..." />
    {:else if items != null}
      <StaffBlockedPayoutList {items} {total} {api} onChanged={() => void loadList()} />
    {/if}
  </div>
</StaffAuthGate>
