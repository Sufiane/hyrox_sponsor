<script lang="ts">
  import { onMount } from 'svelte';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { BANNER_WARN_CLASS } from '../ui/ui-classes.ts';
  import { payoutGateMessage } from './payout-gate-copy.ts';
  import { payoutHoldActionLabel, payoutHoldMessage } from './payout-hold-copy.ts';
  import PayoutCtaLink from './PayoutCtaLink.svelte';
  import type { ConnectApi, PayoutHoldsResponse } from './connect-api.ts';

  interface Props {
    api: ConnectApi;
    onloaded?: (response: PayoutHoldsResponse | null) => void;
  }

  let { api, onloaded }: Props = $props();

  let response = $state<PayoutHoldsResponse | null>(null);

  const actionLabel = $derived(response == null ? null : payoutHoldActionLabel(response.payoutStatus));
  const gateMessage = $derived(
    response == null || response.holds.length > 0 ? null : payoutGateMessage(response.payoutStatus, 'entries'),
  );

  let destroyed = false;

  async function load(): Promise<void> {
    try {
      const result = await api.fetchPayoutHolds();

      if (!destroyed && result.ok) {
        response = result.value;
        onloaded?.(result.value);
      } else if (!destroyed) {
        onloaded?.(null);
      }
    } catch {
      response = null;
      onloaded?.(null);
    }
  }

  onMount(() => {
    void load();

    return () => {
      destroyed = true;
    };
  });
</script>

{#if response != null && response.holds.length > 0}
  <section role="status" aria-label="Held auctions" class="flex max-w-md flex-col gap-2">
    <ul class="flex flex-col gap-2">
      {#each response.holds as hold (`${hold.kind}:${hold.raceEntryId}`)}
        <li class={`flex flex-col gap-1 ${BANNER_WARN_CLASS}`}>
          <p class="font-medium">{hold.raceName}</p>
          <p>
            <time datetime={hold.raceDate}>{formatRaceDate(hold.raceDate, 'UTC')}</time>
          </p>
          <p>{payoutHoldMessage(hold.kind, hold.auctionCount)}</p>
          {#if hold.deadlineAt != null}
            <p>
              Scheduled to close
              <time datetime={hold.deadlineAt}>{formatRaceDate(hold.deadlineAt, 'UTC')}</time>.
            </p>
          {/if}
        </li>
      {/each}
    </ul>
    {#if actionLabel != null}
      <div><PayoutCtaLink label={actionLabel} /></div>
    {/if}
  </section>
{:else if gateMessage != null}
  <div role="status" class={`flex max-w-md flex-col items-start gap-3 ${BANNER_WARN_CLASS}`}>
    <p>{gateMessage}</p>
    {#if actionLabel != null}
      <PayoutCtaLink label={actionLabel} />
    {/if}
  </div>
{/if}
