<script lang="ts">
  import { onMount } from 'svelte';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { payoutHoldActionLabel, payoutHoldMessage } from './payout-hold-copy.ts';
  import type { ConnectApi, PayoutHoldsResponse } from './connect-api.ts';

  interface Props {
    api: ConnectApi;
  }

  let { api }: Props = $props();

  let response = $state<PayoutHoldsResponse | null>(null);

  const actionLabel = $derived(response == null ? null : payoutHoldActionLabel(response.payoutStatus));

  let destroyed = false;

  async function load(): Promise<void> {
    try {
      const result = await api.fetchPayoutHolds();

      if (!destroyed && result.ok) {
        response = result.value;
      }
    } catch {
      response = null;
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
        <li class="flex flex-col gap-1 rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">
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
      <a class="text-sm font-medium text-amber-900 underline" href="/account/payouts">{actionLabel}</a>
    {/if}
  </section>
{/if}
