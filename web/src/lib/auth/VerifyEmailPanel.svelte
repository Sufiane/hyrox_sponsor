<script lang="ts">
  import { ERROR_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS } from './auth-classes.ts';
  import { authErrorMessage } from './auth-errors.ts';
  import { AuthApiError } from './auth-types.ts';
  import type { Session } from './session.svelte.ts';

  interface Props {
    session: Session;
    token?: string | null;
  }

  let { session, token }: Props = $props();

  type Phase = 'idle' | 'verifying' | 'verified' | 'invalid';

  let phase = $state<Phase>('idle');
  let email = $state('');
  let resendPending = $state(false);
  let resendSent = $state(false);
  let resendError = $state<string | null>(null);
  let started = false;

  async function runVerify(value: string): Promise<void> {
    try {
      await session.verifyEmail(value);
      phase = 'verified';
    } catch {
      phase = 'invalid';
    }
  }

  $effect(() => {
    if (started) {
      return;
    }

    started = true;

    if (token != null && token !== '') {
      phase = 'verifying';
      void runVerify(token);
    }
  });

  async function handleResend(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    resendError = null;
    resendPending = true;

    try {
      await session.resendVerification(email.trim());
      resendSent = true;
    } catch (error) {
      resendError =
        error instanceof AuthApiError ? authErrorMessage(error.code, error.status) : authErrorMessage('request_failed');
    } finally {
      resendPending = false;
    }
  }
</script>

{#if phase === 'verifying'}
  <p role="status" class="text-sm text-slate-900">Verifying your email...</p>
{:else if phase === 'verified'}
  <div class="flex w-full max-w-sm flex-col gap-4" role="status">
    <p class="text-sm text-slate-900">Your email is verified.</p>
    <a class="text-sm font-medium text-blue-700 underline" href="/login">Sign in</a>
  </div>
{:else}
  {#if phase === 'invalid'}
    <p role="alert" class={ERROR_CLASS}>This verification link is invalid or has expired.</p>
  {/if}

  <form class="flex w-full max-w-sm flex-col gap-4" novalidate onsubmit={handleResend}>
    <div class="flex flex-col gap-1">
      <label for="verify-email" class={LABEL_CLASS}>Email</label>
      <input id="verify-email" class={INPUT_CLASS} type="email" autocomplete="email" bind:value={email} />
    </div>

    <div role="alert">
      {#if resendError != null}
        <p class={ERROR_CLASS}>{resendError}</p>
      {/if}
    </div>

    <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={resendPending}>
      {resendPending ? 'Sending...' : 'Resend verification email'}
    </button>

    {#if resendSent}
      <p role="status" class="text-sm text-green-700">Verification email sent. Check your inbox.</p>
    {/if}
  </form>
{/if}
