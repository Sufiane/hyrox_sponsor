<script lang="ts">
  import { onMount } from 'svelte';
  import { payoutGateMessage } from './payout-gate-copy.ts';
  import type { PayoutGateContext } from './payout-gate-copy.ts';
  import type { ConnectApi, ConnectStatus } from './connect-api.ts';

  interface Props {
    api: ConnectApi;
    context: PayoutGateContext;
  }

  let { api, context }: Props = $props();

  let status = $state<ConnectStatus | null>(null);

  const message = $derived(status == null ? null : payoutGateMessage(status, context));

  let destroyed = false;

  async function load(): Promise<void> {
    try {
      const result = await api.fetchConnectStatus();

      if (!destroyed && result.ok) {
        status = result.value.status;
      }
    } catch {
      status = null;
    }
  }

  onMount(() => {
    void load();

    return () => {
      destroyed = true;
    };
  });
</script>

{#if message != null}
  <p role="status" class="max-w-md rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">
    {message}
    <a class="font-medium underline" href="/account/payouts">Go to payouts</a>
  </p>
{/if}
