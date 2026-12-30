<script lang="ts">
  import type { BidderDisputeJson } from '@hyrox-sponsor/shared/bidder-portal';
  import { tick } from 'svelte';
  import type { ApiResult } from '../results/api-result.ts';
  import { BANNER_DANGER_CLASS, CARD_CLASS, FOCUS_RING_CLASS, SECONDARY_BUTTON_CLASS } from '../ui/ui-classes.ts';
  import type { RaiseDisputeResponse } from './dispute-api.ts';
  import DisputeForm from './DisputeForm.svelte';
  import { formatPortalDate } from './format-portal-date.ts';
  import { disputeCopy } from './standing-copy.ts';

  interface Props {
    dispute: BidderDisputeJson | null;
    canRaiseDispute: boolean;
    raise: (reason: string) => Promise<ApiResult<RaiseDisputeResponse>>;
    onraised: () => Promise<boolean>;
    onrefresh: () => Promise<boolean>;
    onsignedout: () => void;
  }

  let { dispute, canRaiseDispute, raise, onraised, onrefresh, onsignedout }: Props = $props();

  const UNAVAILABLE_TEXT = 'You can raise a dispute once the proof is approved and no dispute is open.';

  let region = $state<HTMLElement | null>(null);

  const copy = $derived(dispute == null ? null : disputeCopy(dispute.state));
  let notice = $state<string | null>(null);
  let retry = $state<(() => Promise<void>) | null>(null);

  async function sync(reload: () => Promise<boolean>, message: string | null): Promise<void> {
    notice = null;
    retry = null;

    const refreshed = await reload();

    if (!refreshed) {
      retry = () => sync(reload, message);

      return;
    }

    notice = message;
    await tick();
    region?.focus();
  }
</script>

<section aria-labelledby="dispute-heading" class="{CARD_CLASS} flex flex-col gap-3">
  <h2 id="dispute-heading" class="text-lg font-black tracking-tight uppercase">Dispute</h2>

  <div role="status" tabindex="-1" bind:this={region} class="flex flex-col gap-2 {FOCUS_RING_CLASS}">
    {#if dispute != null && copy != null}
      <div class="flex flex-wrap items-center gap-2">
        <span class={copy.badgeClass}>{copy.label}</span>
      </div>
      <p class="text-sm">{copy.hint}</p>
      <p class="text-sm text-ink-soft">
        Raised on {formatPortalDate(dispute.raisedAt)}{#if dispute.resolvedAt != null}, resolved on {formatPortalDate(
            dispute.resolvedAt,
          )}{/if}.
      </p>
    {:else if !canRaiseDispute}
      <p class="text-sm text-ink-soft">{UNAVAILABLE_TEXT}</p>
    {/if}
    {#if notice != null}
      <p class="text-sm font-medium">{notice}</p>
    {/if}
  </div>

  {#if retry != null}
    <div class="flex flex-col items-start gap-2">
      <p role="alert" class={BANNER_DANGER_CLASS}>We could not refresh this page. Your changes may not show yet.</p>
      <button class="{SECONDARY_BUTTON_CLASS} min-h-11" type="button" onclick={() => void retry?.()}>Try again</button>
    </div>
  {/if}

  {#if canRaiseDispute}
    <DisputeForm
      {raise}
      onraised={() => void sync(onraised, null)}
      onrefresh={(message) => void sync(onrefresh, message)}
      {onsignedout}
    />
  {/if}
</section>
