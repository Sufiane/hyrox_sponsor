<script lang="ts">
  import { TOS_VERSION } from '@hyrox-sponsor/shared/tos-version';
  import {
    ERROR_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from './auth-classes.ts';
  import { authErrorMessage } from './auth-errors.ts';
  import { AuthApiError } from './auth-types.ts';
  import type { Session } from './session.svelte.ts';
  import { validateSignup } from './validation.ts';
  import type { FieldErrors } from './validation.ts';

  interface Props {
    session: Session;
  }

  let { session }: Props = $props();

  const RESEND_COOLDOWN_SECONDS = 60;

  let name = $state('');
  let email = $state('');
  let password = $state('');
  let confirmPassword = $state('');
  let adultAttested = $state(false);
  let tosAccepted = $state(false);
  let fieldErrors = $state<FieldErrors>({});
  let serverError = $state<string | null>(null);
  let pending = $state(false);
  let verificationSent = $state(false);
  let resendPending = $state(false);
  let resendSent = $state(false);
  let resendError = $state<string | null>(null);
  let resendCooldownSeconds = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | null = null;

  const resendDisabled = $derived(resendPending || resendCooldownSeconds > 0);

  function startCooldown(): void {
    resendCooldownSeconds = RESEND_COOLDOWN_SECONDS;

    if (cooldownTimer != null) {
      clearInterval(cooldownTimer);
    }

    cooldownTimer = setInterval(() => {
      resendCooldownSeconds -= 1;

      if (resendCooldownSeconds <= 0) {
        resendCooldownSeconds = 0;

        if (cooldownTimer != null) {
          clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
      }
    }, 1000);
  }

  async function handleResend(): Promise<void> {
    resendError = null;
    resendPending = true;

    try {
      await session.resendVerification(email.trim());
      resendSent = true;
      startCooldown();
    } catch (error) {
      resendError =
        error instanceof AuthApiError ? authErrorMessage(error.code, error.status) : authErrorMessage('request_failed');
    } finally {
      resendPending = false;
    }
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    serverError = null;
    fieldErrors = validateSignup({
      name,
      email,
      password,
      confirmPassword,
      adultAttested,
      tosAccepted,
    });

    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    pending = true;

    try {
      await session.signup({
        name: name.trim(),
        email: email.trim(),
        password,
        adultAttested,
        tosVersion: TOS_VERSION,
      });
      verificationSent = true;
    } catch (error) {
      serverError =
        error instanceof AuthApiError ? authErrorMessage(error.code, error.status) : authErrorMessage('request_failed');
    } finally {
      pending = false;
    }
  }

  $effect(() => {
    return () => {
      if (cooldownTimer != null) {
        clearInterval(cooldownTimer);
      }
    };
  });
</script>

{#if verificationSent}
  <div class="flex w-full max-w-sm flex-col gap-4" role="status">
    <p class="text-sm text-slate-900">Check your email for a verification link.</p>
    <p class="text-sm text-slate-700">We sent a verification link to {email.trim()}.</p>

    <div role="alert">
      {#if resendError != null}
        <p class={ERROR_CLASS}>{resendError}</p>
      {/if}
    </div>

    <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={handleResend} disabled={resendDisabled}>
      {#if resendPending}
        Sending...
      {:else if resendCooldownSeconds > 0}
        Resend in {resendCooldownSeconds}s
      {:else}
        Resend verification email
      {/if}
    </button>

    {#if resendSent}
      <p class="text-sm text-green-700">Verification email sent. Check your inbox.</p>
    {/if}
  </div>
{:else}
  <form class="flex w-full max-w-sm flex-col gap-4" novalidate onsubmit={handleSubmit}>
    <div class="flex flex-col gap-1">
      <label for="signup-name" class={LABEL_CLASS}>Name</label>
      <input
        id="signup-name"
        class={INPUT_CLASS}
        type="text"
        autocomplete="name"
        bind:value={name}
        aria-invalid={fieldErrors.name != null}
        aria-describedby={fieldErrors.name != null ? 'signup-name-error' : undefined}
      />
      {#if fieldErrors.name != null}
        <p id="signup-name-error" class={ERROR_CLASS}>{fieldErrors.name}</p>
      {/if}
    </div>

    <div class="flex flex-col gap-1">
      <label for="signup-email" class={LABEL_CLASS}>Email</label>
      <input
        id="signup-email"
        class={INPUT_CLASS}
        type="email"
        autocomplete="email"
        bind:value={email}
        aria-invalid={fieldErrors.email != null}
        aria-describedby={fieldErrors.email != null ? 'signup-email-error' : undefined}
      />
      {#if fieldErrors.email != null}
        <p id="signup-email-error" class={ERROR_CLASS}>{fieldErrors.email}</p>
      {/if}
    </div>

    <div class="flex flex-col gap-1">
      <label for="signup-password" class={LABEL_CLASS}>Password</label>
      <input
        id="signup-password"
        class={INPUT_CLASS}
        type="password"
        autocomplete="new-password"
        bind:value={password}
        aria-invalid={fieldErrors.password != null}
        aria-describedby={fieldErrors.password != null ? 'signup-password-error' : 'signup-password-hint'}
      />
      <p id="signup-password-hint" class="text-xs text-slate-700">10 to 128 characters.</p>
      {#if fieldErrors.password != null}
        <p id="signup-password-error" class={ERROR_CLASS}>{fieldErrors.password}</p>
      {/if}
    </div>

    <div class="flex flex-col gap-1">
      <label for="signup-confirm" class={LABEL_CLASS}>Confirm password</label>
      <input
        id="signup-confirm"
        class={INPUT_CLASS}
        type="password"
        autocomplete="new-password"
        bind:value={confirmPassword}
        aria-invalid={fieldErrors.confirmPassword != null}
        aria-describedby={fieldErrors.confirmPassword != null ? 'signup-confirm-error' : undefined}
      />
      {#if fieldErrors.confirmPassword != null}
        <p id="signup-confirm-error" class={ERROR_CLASS}>{fieldErrors.confirmPassword}</p>
      {/if}
    </div>

    <div class="flex flex-col gap-1">
      <label class="flex items-center gap-2 text-sm text-slate-900">
        <input
          type="checkbox"
          class="size-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          bind:checked={adultAttested}
          aria-invalid={fieldErrors.adultAttested != null}
          aria-describedby={fieldErrors.adultAttested != null ? 'signup-adult-error' : undefined}
        />
        I am 18 or older
      </label>
      {#if fieldErrors.adultAttested != null}
        <p id="signup-adult-error" class={ERROR_CLASS}>{fieldErrors.adultAttested}</p>
      {/if}
    </div>

    <div class="flex flex-col gap-1">
      <label class="flex items-start gap-2 text-sm text-slate-900">
        <input
          type="checkbox"
          class="mt-0.5 size-4 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          bind:checked={tosAccepted}
          aria-invalid={fieldErrors.tosAccepted != null}
          aria-describedby={fieldErrors.tosAccepted != null ? 'signup-tos-error' : undefined}
        />
        <span>
          I agree to the
          <a
            class="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            href="/terms"
            target="_blank"
            rel="noopener">Terms of Service</a
          ></span
        >
      </label>
      {#if fieldErrors.tosAccepted != null}
        <p id="signup-tos-error" class={ERROR_CLASS}>{fieldErrors.tosAccepted}</p>
      {/if}
    </div>

    <div role="alert">
      {#if serverError != null}
        <p class={ERROR_CLASS}>{serverError}</p>
      {/if}
    </div>

    <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={pending}>
      {pending ? 'Creating account...' : 'Create account'}
    </button>
  </form>
{/if}
