<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import { authedTrustApi } from '../../../lib/trust/authed-trust-api.ts';
  import TrustScorePanel from '../../../lib/trust/TrustScorePanel.svelte';

  const api = authedTrustApi();
</script>

<svelte:head>
  <title>Profile</title>
</svelte:head>

<AuthGate {session} {goto}>
  <main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-slate-900">
    <header class="flex flex-col gap-1">
      <p class="text-sm"><a class="underline" href="/">Home</a></p>
      <h1 class="text-lg font-semibold">Profile</h1>
      {#if session.athlete != null}
        <p class="text-sm font-medium">{session.athlete.name}</p>
        <p class="text-sm text-slate-700">{session.athlete.email}</p>
        <p class="text-sm">
          <a class="underline" href={`/athletes/${encodeURIComponent(session.athlete.id)}`}>View public profile</a>
        </p>
      {/if}
    </header>

    <TrustScorePanel {api} />
  </main>
</AuthGate>
