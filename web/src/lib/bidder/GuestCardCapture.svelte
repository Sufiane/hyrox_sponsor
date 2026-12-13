<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { ApiResult } from '../results/api-result.ts';
  import type { BidderApi, BidderTokenResponse } from './bidder-api.ts';
  import { bidderErrorMessage } from './bidder-errors.ts';
  import type { BidderTokenStore } from './bidder-token-store.ts';
  import type { CardElementLike, CardSaveResult, StripeClient, StripeLoader } from './stripe-loader.ts';

  type Phase =
    | 'idle'
    | 'loading'
    | 'ready'
    | 'confirming'
    | 'finalizing'
    | 'finalize_failed'
    | 'saved'
    | 'declined'
    | 'error'
    | 'token_required'
    | 'recovery_requested'
    | 'unconfigured';

  interface Props {
    api: BidderApi;
    stripeLoader: StripeLoader;
    tokenStore: BidderTokenStore;
  }

  const RECOVERY_REQUESTED_MESSAGE =
    'If this email has a saved card, a sign-in link is on its way. It expires in 15 minutes.';
  const FINALIZE_FAILED_MESSAGE = 'Your card is saved, but we could not finish signing you in.';

  let { api, stripeLoader, tokenStore }: Props = $props();

  let phase = $state<Phase>('idle');
  let email = $state('');
  let message = $state<string | null>(null);
  let sendingLink = $state(false);
  let savedCard = $state<{ brand: string; last4: string } | null>(null);
  let container = $state<HTMLDivElement>();

  let stripe: StripeClient | null = null;
  let card: CardElementLike | null = null;
  let clientSecret = '';
  let destroyed = false;

  const showForm = $derived(
    phase === 'idle' || phase === 'error' || phase === 'declined' || phase === 'loading' || phase === 'token_required',
  );
  const cardVisible = $derived(phase === 'ready' || phase === 'confirming');
  const showMessage = $derived(
    message != null &&
      (phase === 'error' ||
        phase === 'declined' ||
        phase === 'token_required' ||
        phase === 'unconfigured' ||
        phase === 'finalize_failed'),
  );

  function teardownCard(): void {
    card?.destroy();
    card = null;
  }

  function fail(next: Phase, text: string): void {
    message = text;
    phase = next;
  }

  async function start(): Promise<void> {
    phase = 'loading';
    message = null;
    teardownCard();

    try {
      stripe = await stripeLoader();
    } catch {
      if (!destroyed) {
        fail('error', bidderErrorMessage('request_failed'));
      }

      return;
    }

    if (destroyed) {
      return;
    }

    if (stripe == null) {
      fail('unconfigured', 'Card payments are not configured.');

      return;
    }

    const result = await api.createSetupIntent(email.trim(), tokenStore.get());

    if (destroyed) {
      return;
    }

    if (!result.ok) {
      if (result.code === 'bidder_token_required') {
        fail('token_required', bidderErrorMessage(result.code));

        return;
      }

      fail('error', bidderErrorMessage(result.code, result.status));

      return;
    }

    tokenStore.set(result.value.bidderToken, result.value.bidderTokenExpiresAt);
    clientSecret = result.value.clientSecret;
    phase = 'ready';
    await tick();

    if (destroyed) {
      return;
    }

    try {
      card = stripe.createCardElement();

      if (container != null) {
        card.mount(container);
      }
    } catch {
      fail('error', bidderErrorMessage('request_failed'));
    }
  }

  async function requestLink(): Promise<void> {
    if (sendingLink) {
      return;
    }

    sendingLink = true;
    message = null;

    const result = await api.requestRecovery(email.trim());

    sendingLink = false;

    if (result.ok) {
      phase = 'recovery_requested';

      return;
    }

    message = bidderErrorMessage(result.code, result.status);
  }

  function startOver(): void {
    message = null;
    phase = 'idle';
  }

  async function save(): Promise<void> {
    if (stripe == null || card == null) {
      return;
    }

    phase = 'confirming';

    let outcome: CardSaveResult;

    try {
      outcome = await stripe.saveCard(card, clientSecret);
    } catch {
      if (!destroyed) {
        fail('error', bidderErrorMessage('request_failed'));
      }

      return;
    }

    if (destroyed) {
      if (outcome.ok) {
        await exchangeToken();
      }

      return;
    }

    if (outcome.ok) {
      savedCard = { brand: outcome.brand, last4: outcome.last4 };
      await finalize();

      return;
    }

    fail('declined', outcome.message);
  }

  // Runs even after unmount: the setup token can only be upgraded with this clientSecret, which dies with the component.
  async function exchangeToken(): Promise<ApiResult<BidderTokenResponse>> {
    const result = await api.reissueToken(clientSecret, tokenStore.get());

    if (result.ok) {
      tokenStore.set(result.value.bidderToken, result.value.bidderTokenExpiresAt);
    }

    return result;
  }

  async function finalize(): Promise<void> {
    phase = 'finalizing';
    message = null;

    const result = await exchangeToken();

    if (destroyed) {
      return;
    }

    if (result.ok) {
      phase = 'saved';

      return;
    }

    if (result.code === 'bidder_token_required') {
      fail('token_required', bidderErrorMessage(result.code));

      return;
    }

    if (result.code === 'card_not_saved') {
      savedCard = null;
      fail('declined', bidderErrorMessage(result.code));

      return;
    }

    if (result.code === 'setup_intent_not_succeeded') {
      fail('finalize_failed', bidderErrorMessage(result.code));

      return;
    }

    fail('finalize_failed', FINALIZE_FAILED_MESSAGE);
  }

  onDestroy((): void => {
    destroyed = true;
    teardownCard();
  });
</script>

<section class="flex flex-col gap-4">
  {#if showForm}
    <form
      class="flex flex-col gap-3"
      onsubmit={(event: SubmitEvent): void => {
        event.preventDefault();
        void start();
      }}
    >
      <label class="flex flex-col gap-1 text-sm">
        Email
        <input
          class="rounded border border-slate-300 px-3 py-2"
          type="email"
          autocomplete="email"
          required
          bind:value={email}
          disabled={phase === 'loading' || sendingLink}
        />
      </label>
      <button
        class="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
        type="submit"
        disabled={phase === 'loading' || sendingLink}
      >
        {phase === 'loading' ? 'Loading…' : 'Continue'}
      </button>
    </form>
  {/if}

  <div class:hidden={!cardVisible} class="flex flex-col gap-3">
    <div class="rounded border border-slate-300 p-3" data-testid="card-element" bind:this={container}></div>
    {#if cardVisible}
      <button
        class="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
        type="button"
        onclick={(): void => void save()}
        disabled={phase === 'confirming'}
      >
        {phase === 'confirming' ? 'Saving…' : 'Save card'}
      </button>
    {/if}
  </div>

  {#if phase === 'finalizing'}
    <p class="text-sm text-slate-700" role="status">Finishing up…</p>
  {/if}

  {#if phase === 'saved' && savedCard != null}
    <p class="text-sm text-green-900">Card saved: {savedCard.brand} ending {savedCard.last4}</p>
  {/if}

  {#if showMessage}
    <p class="text-sm text-red-800" role="alert">{message}</p>
  {/if}

  {#if phase === 'token_required'}
    <button
      class="self-start rounded border border-slate-300 px-4 py-2 disabled:opacity-50"
      type="button"
      onclick={(): void => void requestLink()}
      disabled={sendingLink}
    >
      {sendingLink ? 'Sending…' : 'Email me a sign-in link'}
    </button>
  {/if}

  {#if phase === 'recovery_requested'}
    <p class="text-sm text-slate-800" role="status">{RECOVERY_REQUESTED_MESSAGE}</p>
    <button class="self-start underline" type="button" onclick={startOver}>Use a different email</button>
  {/if}

  {#if phase === 'error' || phase === 'declined'}
    <button class="self-start underline" type="button" onclick={(): void => void start()}>Try again</button>
  {/if}

  {#if phase === 'finalize_failed'}
    <button class="self-start underline" type="button" onclick={(): void => void finalize()}>Try again</button>
  {/if}
</section>
