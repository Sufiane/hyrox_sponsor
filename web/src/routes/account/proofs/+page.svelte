<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import { EYEBROW_DARK_CLASS, PAGE_TITLE_CLASS } from '../../../lib/ui/ui-classes.ts';
  import { authedConnectApi } from '../../../lib/connect/authed-connect-api.ts';
  import PayoutGateBanner from '../../../lib/connect/PayoutGateBanner.svelte';
  import { authedProofApi } from '../../../lib/proofs/authed-proof-api.ts';
  import { proofErrorMessage } from '../../../lib/proofs/proof-errors.ts';
  import type { OwnProof } from '../../../lib/proofs/proof-types.ts';
  import ProofList from '../../../lib/proofs/ProofList.svelte';

  const api = authedProofApi();
  const connectApi = authedConnectApi();

  let items = $state<OwnProof[] | null>(null);
  let loadError = $state<string | null>(null);

  async function loadProofs(): Promise<void> {
    loadError = null;

    try {
      const result = await api.listOwn();

      if (result.ok) {
        items = result.value.items;
      } else {
        loadError = proofErrorMessage(result.code, result.status);
      }
    } catch {
      loadError = proofErrorMessage('request_failed');
    }
  }

  $effect(() => {
    if (session.status === 'authenticated') {
      void loadProofs();
    }
  });
</script>

<svelte:head>
  <title>Sponsorship proof</title>
</svelte:head>

<AuthGate {session} {goto}>
  <main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <header class="flex flex-col gap-1">
      <p class="text-sm"><a class="underline" href="/">Home</a></p>
      <p class={EYEBROW_DARK_CLASS}>Your account</p>
      <h1 class={PAGE_TITLE_CLASS}>Sponsorship proof</h1>
      <PayoutGateBanner api={connectApi} context="proofs" />
      <p class="max-w-md text-sm text-ink-soft">
        Upload a photo or video showing the sponsor on your body at the race.
      </p>
    </header>

    {#if loadError != null}
      <p role="alert" class="text-sm text-danger">{loadError}</p>
    {:else if items == null}
      <p role="status" class="text-sm text-ink-soft">Loading your sponsorships...</p>
    {:else}
      <ProofList {items} {api} onChanged={() => void loadProofs()} />
    {/if}
  </main>
</AuthGate>
