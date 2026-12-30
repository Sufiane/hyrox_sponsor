<script lang="ts">
  import type { BidderApi } from '../bidder/bidder-api.ts';
  import { bidderErrorMessage } from '../bidder/bidder-errors.ts';
  import {
    BANNER_SUCCESS_CLASS,
    ERROR_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';

  interface Props {
    api: Pick<BidderApi, 'requestRecovery'>;
  }

  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const SENT_MESSAGE = 'If that email has a saved card, a sign-in link is on its way. Check your inbox.';

  let { api }: Props = $props();

  let email = $state('');
  let error = $state<string | null>(null);
  let sent = $state(false);
  let busy = $state(false);
  let pending = false;

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (pending) {
      return;
    }

    const trimmed = email.trim();

    if (!EMAIL_PATTERN.test(trimmed)) {
      error = bidderErrorMessage('email_invalid');
      sent = false;

      return;
    }

    pending = true;
    busy = true;
    error = null;

    const result = await api.requestRecovery(trimmed);

    pending = false;
    busy = false;

    if (result.ok) {
      sent = true;

      return;
    }

    sent = false;
    error = bidderErrorMessage(result.code, result.status);
  }
</script>

<form class="flex flex-col gap-3" onsubmit={submit} novalidate>
  <div class="flex flex-col gap-1">
    <label class={LABEL_CLASS} for="recovery-email">Email you bid with</label>
    <input
      id="recovery-email"
      class="{INPUT_CLASS} min-h-11 text-base"
      type="email"
      autocomplete="email"
      inputmode="email"
      bind:value={email}
      aria-invalid={error != null}
      aria-describedby={error != null ? 'recovery-email-hint recovery-email-error' : 'recovery-email-hint'}
    />
    <p id="recovery-email-hint" class={HINT_CLASS}>We email a sign-in link to this address.</p>
  </div>

  <div aria-live="polite">
    {#if error != null}
      <p id="recovery-email-error" class={ERROR_CLASS}>{error}</p>
    {/if}
    {#if sent}
      <p class={BANNER_SUCCESS_CLASS}>{SENT_MESSAGE}</p>
    {/if}
  </div>

  <button class="{PRIMARY_BUTTON_CLASS} min-h-11 self-start" type="submit" disabled={busy}>
    {busy ? 'Sending…' : sent ? 'Send again' : 'Email me a sign-in link'}
  </button>
</form>
