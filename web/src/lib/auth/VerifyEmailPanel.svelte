<script lang="ts">
  import { AUTH_INPUT_CLASS, AUTH_PRIMARY_BUTTON_CLASS, ERROR_CLASS, LABEL_CLASS } from './auth-classes.ts';
  import {
    BANNER_DANGER_CLASS,
    BANNER_SUCCESS_CLASS,
    HINT_CLASS,
    LINK_CLASS,
    SUCCESS_CLASS,
  } from '../ui/ui-classes.ts';
  import { authErrorMessage } from './auth-errors.ts';
  import { AuthApiError } from './auth-types.ts';
  import { ResendCooldown } from './resend-cooldown.svelte.ts';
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
  const cooldown = new ResendCooldown();

  const resendDisabled = $derived(resendPending || cooldown.seconds > 0);

  $effect(() => () => cooldown.stop());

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
      cooldown.start();
    } catch (error) {
      resendError =
        error instanceof AuthApiError ? authErrorMessage(error.code, error.status) : authErrorMessage('request_failed');
    } finally {
      resendPending = false;
    }
  }
</script>

{#if phase === 'verifying'}
  <p role="status" class="text-sm text-ink">Verifying your email...</p>
{:else if phase === 'verified'}
  <div class="flex w-full max-w-sm flex-col gap-4">
    <p role="status" class={BANNER_SUCCESS_CLASS}>Your email is verified.</p>
    <a class="{LINK_CLASS} text-sm" href="/login">Sign in</a>
  </div>
{:else}
  <div class="flex w-full max-w-sm flex-col gap-4">
    {#if phase === 'invalid'}
      <div role="alert" class={BANNER_DANGER_CLASS}>
        <p>This verification link is invalid or has expired.</p>
        <p>It may already have been used. If you already verified your email, you can sign in.</p>
      </div>
      <a class="{LINK_CLASS} text-sm" href="/login">Sign in</a>
    {:else}
      <p class={HINT_CLASS}>Enter your email and we will send a new link.</p>
    {/if}

    <form class="flex flex-col gap-4" novalidate onsubmit={handleResend}>
      <div class="flex flex-col gap-1">
        <label for="verify-email" class={LABEL_CLASS}>Email</label>
        <input id="verify-email" class={AUTH_INPUT_CLASS} type="email" autocomplete="email" bind:value={email} />
      </div>

      <div role="alert">
        {#if resendError != null}
          <p class={ERROR_CLASS}>{resendError}</p>
        {/if}
      </div>

      <button type="submit" class={AUTH_PRIMARY_BUTTON_CLASS} disabled={resendDisabled}>
        {#if resendPending}
          Sending...
        {:else if cooldown.seconds > 0}
          Resend in {cooldown.seconds}s
        {:else}
          Resend verification email
        {/if}
      </button>

      {#if resendSent}
        <p role="status" class={SUCCESS_CLASS}>Verification email sent. Check your inbox.</p>
      {/if}
    </form>

    <div class="flex flex-wrap gap-4 text-sm">
      <a class={LINK_CLASS} href="/signup">Use a different email</a>
      <a class={LINK_CLASS} href="/login">Back to sign in</a>
    </div>
  </div>
{/if}
