<script lang="ts">
  import type { ApiResult } from '../results/api-result.ts';
  import {
    BANNER_WARN_CLASS,
    ERROR_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import type { RaiseDisputeResponse } from './dispute-api.ts';
  import { disputeOutcome } from './dispute-errors.ts';

  interface Props {
    raise: (reason: string) => Promise<ApiResult<RaiseDisputeResponse>>;
    onraised: () => void;
    onrefresh: (message: string) => void;
    onsignedout: () => void;
  }

  const MAX_LENGTH = 1000;
  const BLANK_MESSAGE = 'Describe what went wrong before sending.';

  let { raise, onraised, onrefresh, onsignedout }: Props = $props();

  let reason = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);
  let pending = false;

  const blank = $derived(reason.trim() === '');

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (pending) {
      return;
    }

    if (blank) {
      error = BLANK_MESSAGE;

      return;
    }

    pending = true;
    busy = true;
    error = null;

    const result = await raise(reason.trim());

    pending = false;
    busy = false;

    if (result.ok) {
      reason = '';
      onraised();

      return;
    }

    const outcome = disputeOutcome(result.code, result.status);

    if (outcome.kind === 'signed_out') {
      onsignedout();

      return;
    }

    if (outcome.kind === 'refetch') {
      onrefresh(outcome.message);

      return;
    }

    error = outcome.message;
  }
</script>

<form class="flex flex-col gap-3" onsubmit={submit} novalidate>
  <p class={BANNER_WARN_CLASS}>
    Raising a dispute pauses payout to the athlete while staff review it. Only raise one if something is wrong.
  </p>
  <div class="flex flex-col gap-1">
    <label class={LABEL_CLASS} for="dispute-reason">What went wrong?</label>
    <textarea
      id="dispute-reason"
      class="{INPUT_CLASS} min-h-32 text-base"
      maxlength={MAX_LENGTH}
      rows="5"
      bind:value={reason}
      aria-invalid={error != null}
      aria-describedby={error != null ? 'dispute-hint dispute-error' : 'dispute-hint'}></textarea>
    <div class="flex justify-between gap-3">
      <p id="dispute-hint" class={HINT_CLASS}>Be specific. Staff read this before deciding.</p>
      <p class={HINT_CLASS} aria-hidden="true">{reason.length}/{MAX_LENGTH}</p>
    </div>
  </div>

  <div role="alert">
    {#if error != null}
      <p id="dispute-error" class={ERROR_CLASS}>{error}</p>
    {/if}
  </div>

  <button class="{PRIMARY_BUTTON_CLASS} min-h-11 self-start" type="submit" disabled={busy || blank}>
    {busy ? 'Sending…' : 'Raise dispute'}
  </button>
</form>
