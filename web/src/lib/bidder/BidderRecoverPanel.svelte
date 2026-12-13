<script lang="ts">
  import type { BidderApi } from './bidder-api.ts';
  import { bidderErrorMessage } from './bidder-errors.ts';
  import type { BidderTokenStore } from './bidder-token-store.ts';

  type Phase = 'ready' | 'redeeming' | 'signed_in' | 'invalid' | 'retryable';

  interface Props {
    api: BidderApi;
    tokenStore: BidderTokenStore;
    token: string | null;
  }

  const INVALID_CODE = 'bidder_recovery_link_invalid';

  let { api, tokenStore, token }: Props = $props();

  const missingToken = $derived(token == null || token === '');

  let phase = $state<Phase>('ready');
  let message = $state<string | null>(null);
  let pending = false;

  async function redeem(): Promise<void> {
    if (pending || token == null || token === '') {
      return;
    }

    pending = true;
    phase = 'redeeming';
    message = null;

    const result = await api.redeemRecovery(token);

    pending = false;

    if (result.ok) {
      tokenStore.set(result.value.bidderToken, result.value.bidderTokenExpiresAt);
      window.history.replaceState(window.history.state, '', window.location.pathname);
      phase = 'signed_in';

      return;
    }

    if (result.code === INVALID_CODE || result.code === 'validation_failed') {
      message = bidderErrorMessage(INVALID_CODE);
      phase = 'invalid';

      return;
    }

    message = bidderErrorMessage(result.code, result.status);
    phase = 'retryable';
  }
</script>

<section class="flex flex-col gap-4" aria-live="polite">
  {#if missingToken}
    <p class="text-sm text-red-800" role="alert">{bidderErrorMessage(INVALID_CODE)}</p>
    <a class="self-start py-2 font-medium text-blue-700 underline" href="/dev/card">Request a new link</a>
  {:else if phase === 'ready' || phase === 'redeeming'}
    <p class="text-sm text-slate-800">Continue to sign in on this device with your emailed link.</p>
    <button
      class="min-h-11 rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
      type="button"
      onclick={(): void => void redeem()}
      disabled={phase === 'redeeming'}
    >
      {phase === 'redeeming' ? 'Signing in…' : 'Sign in on this device'}
    </button>
  {/if}

  {#if !missingToken && phase === 'signed_in'}
    <p class="text-sm text-green-900" role="status">You are signed in on this device.</p>
  {/if}

  {#if !missingToken && phase === 'invalid'}
    <p class="text-sm text-red-800" role="alert">{message}</p>
    <a class="self-start py-2 font-medium text-blue-700 underline" href="/dev/card">Request a new link</a>
  {/if}

  {#if !missingToken && phase === 'retryable'}
    <p class="text-sm text-red-800" role="alert">{message}</p>
    <button
      class="min-h-11 self-start rounded border border-slate-300 px-4 py-2"
      type="button"
      onclick={(): void => void redeem()}
    >
      Try again
    </button>
  {/if}
</section>
