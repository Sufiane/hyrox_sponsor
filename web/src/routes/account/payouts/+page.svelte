<script lang="ts">
  import { goto, replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import { EYEBROW_DARK_CLASS, PAGE_TITLE_CLASS } from '../../../lib/ui/ui-classes.ts';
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
  <main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <header class="flex flex-col gap-1">
      <p class="text-sm"><a class="underline" href="/">Home</a></p>
      <p class={EYEBROW_DARK_CLASS}>Your account</p>
      <h1 class={PAGE_TITLE_CLASS}>Payouts</h1>
      <p class="text-sm text-ink-soft">
        Connect a payout account with Stripe so you can be paid for sponsorships. Your auctions open only after payouts
        are set up.
      </p>
    </header>

    <PayoutsPanel
      {api}
      {redirect}
      emailVerified={session.athlete?.emailVerified ?? true}
      onrefreshattempted={stripRefreshParam}
      returned={page.url.searchParams.get('return') === '1'}
      refreshed={page.url.searchParams.get('refresh') === '1'}
    />
  </main>
</AuthGate>
