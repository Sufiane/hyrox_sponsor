<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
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
  <div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <PageHeader eyebrow="Your account" title="Profile">
      {#if session.athlete != null}
        <p class="text-sm font-medium">{session.athlete.name}</p>
        <p class="text-sm text-ink-soft">{session.athlete.email}</p>
        <p class="text-sm">
          <a class="underline" href={`/athletes/${encodeURIComponent(session.athlete.id)}`}>View public profile</a>
        </p>
      {/if}
    </PageHeader>

    <TrustScorePanel {api} />

    <CountryPanel api={profileApi} />
  </div>
</AuthGate>
