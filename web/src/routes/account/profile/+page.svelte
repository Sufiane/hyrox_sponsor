<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import { EYEBROW_DARK_CLASS, PAGE_TITLE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import { authedTrustApi } from '../../../lib/trust/authed-trust-api.ts';
  import { authedAccountProfileApi } from '../../../lib/account-profile/authed-account-profile-api.ts';
  import CountryPanel from '../../../lib/account-profile/CountryPanel.svelte';
  import TrustScorePanel from '../../../lib/trust/TrustScorePanel.svelte';

  const api = authedTrustApi();
  const profileApi = authedAccountProfileApi();
</script>

<svelte:head>
  <title>Profile</title>
</svelte:head>

<AuthGate {session} {goto}>
  <main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <header class="flex flex-col gap-1">
      <p class="text-sm"><a class="underline" href="/">Home</a></p>
      <p class={EYEBROW_DARK_CLASS}>Your account</p>
      <h1 class={PAGE_TITLE_CLASS}>Profile</h1>
      {#if session.athlete != null}
        <p class="text-sm font-medium">{session.athlete.name}</p>
        <p class="text-sm text-ink-soft">{session.athlete.email}</p>
        <p class="text-sm">
          <a class="underline" href={`/athletes/${encodeURIComponent(session.athlete.id)}`}>View public profile</a>
        </p>
      {/if}
    </header>

    <TrustScorePanel {api} />

    <CountryPanel api={profileApi} />
  </main>
</AuthGate>
