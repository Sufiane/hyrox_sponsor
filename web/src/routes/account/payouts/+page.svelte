<script lang="ts">
  import { goto, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import { authedConnectApi } from '../../../lib/connect/authed-connect-api.ts';
  import PayoutsPanel from '../../../lib/connect/PayoutsPanel.svelte';

  const api = authedConnectApi();

  function redirect(url: string): void {
    window.location.assign(url);
  }

  function stripRefreshParam(): void {
    const url = new URL(page.url.href);

    url.searchParams.delete('refresh');
    replaceState(`${url.pathname}${url.search}`, {});
  }
</script>

<svelte:head>
  <title>Payouts</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <PageHeader
      eyebrow="Your account"
      title="Payouts"
      subtitle="Connect a payout account with Stripe so you can be paid for sponsorships. Your auctions open only after payouts are set up."
    />

    <PayoutsPanel
      {api}
      {redirect}
      emailVerified={session.athlete?.emailVerified ?? true}
      onrefreshattempted={stripRefreshParam}
      returned={page.url.searchParams.get('return') === '1'}
      refreshed={page.url.searchParams.get('refresh') === '1'}
    />
  </div>
</AuthGate>
