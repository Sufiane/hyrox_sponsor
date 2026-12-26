<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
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
  <div class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <PageHeader
      eyebrow="Your account"
      title="Sponsorship proof"
      subtitle="Upload a photo or video showing the sponsor on your body at the race."
    >
      <PayoutGateBanner api={connectApi} context="proofs" />
    </PageHeader>

    {#if loadError != null}
      <p role="alert" class="text-sm text-danger">{loadError}</p>
    {:else if items == null}
      <p role="status" class="text-sm text-ink-soft">Loading your sponsorships...</p>
    {:else}
      <ProofList {items} {api} onChanged={() => void loadProofs()} />
    {/if}
  </div>
</AuthGate>
