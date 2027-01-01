<script lang="ts">
  import { onMount } from 'svelte';
  import { createBrowserBidderSession } from '../../../lib/bidder/bidder-session.ts';
  import BidderGate from '../../../lib/bidder-portal/BidderGate.svelte';
  import type { PortalState } from '../../../lib/bidder-portal/bidder-portal-state.ts';
  import ExportCard from '../../../lib/privacy/ExportCard.svelte';
  import { runExport } from '../../../lib/privacy/run-export.ts';
  import type { ApiResult } from '../../../lib/results/api-result.ts';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../../lib/ui/ui-classes.ts';

  const session = createBrowserBidderSession();

  let state = $state<PortalState<null>>({ kind: 'loading' });

  function refreshState(): void {
    state = session.tokenStore.get() == null ? { kind: 'signed_out', expired: false } : { kind: 'ready', value: null };
  }

  async function exportData(): Promise<ApiResult<undefined>> {
    const token = session.tokenStore.get();

    if (token == null) {
      state = { kind: 'signed_out', expired: true };

      return { ok: false, status: 401, code: 'bidder_token_required' };
    }

    const result = await runExport(() => session.api.exportData(token), 'hyrox-sponsor-bidder-export.json');

    if (!result.ok && result.status === 401) {
      session.tokenStore.clear();
      state = { kind: 'signed_out', expired: true };
    }

    return result;
  }

  onMount(refreshState);
</script>

<svelte:head>
  <title>Privacy</title>
  <meta name="robots" content="noindex" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Guest bidder</p>
    <h1 class="text-2xl font-black tracking-tight uppercase">Privacy</h1>
  </header>

  <BidderGate {state} recoveryApi={session.api} onretry={refreshState}>
    <ExportCard onexport={exportData} />
    <p class="text-sm">
      <a class="inline-flex min-h-11 items-center {LINK_CLASS}" href="/bidder/bids">Back to my bids</a>
    </p>
  </BidderGate>
</div>
