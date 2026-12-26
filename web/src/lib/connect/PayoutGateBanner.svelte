<script lang="ts">
  import { onMount } from 'svelte';
  import { BANNER_WARN_CLASS } from '../ui/ui-classes.ts';
  import { payoutGateMessage } from './payout-gate-copy.ts';
  import { payoutHoldActionLabel } from './payout-hold-copy.ts';
  import PayoutCtaLink from './PayoutCtaLink.svelte';
  import type { PayoutGateContext } from './payout-gate-copy.ts';
  import type { ConnectApi, ConnectStatus } from './connect-api.ts';

  interface Props {
    api: ConnectApi;
    context: PayoutGateContext;
  }

  let { api, context }: Props = $props();

  let status = $state<ConnectStatus | null>(null);

  const message = $derived(status == null ? null : payoutGateMessage(status, context));
  const actionLabel = $derived(status == null ? null : payoutHoldActionLabel(status));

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
  <div role="status" class={`flex max-w-md flex-col items-start gap-3 ${BANNER_WARN_CLASS}`}>
    <p>{message}</p>
    {#if actionLabel != null}
      <PayoutCtaLink label={actionLabel} />
    {/if}
  </div>
{/if}
