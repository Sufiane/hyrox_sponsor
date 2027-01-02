<script lang="ts">
  import { TOS_VERSION } from '@hyrox-sponsor/shared/tos-version';
  import {
    AUTH_INPUT_CLASS,
    AUTH_PRIMARY_BUTTON_CLASS,
    AUTH_SECONDARY_BUTTON_CLASS,
    ERROR_CLASS,
    LABEL_CLASS,
  } from './auth-classes.ts';
  import { LINK_CLASS, SUCCESS_CLASS } from '../ui/ui-classes.ts';
  import PasswordField from './PasswordField.svelte';
  import { ResendCooldown } from './resend-cooldown.svelte.ts';
  import { authErrorMessage } from './auth-errors.ts';
  import { AuthApiError } from './auth-types.ts';
  import type { Session } from './session.svelte.ts';
  import { validateSignup } from './validation.ts';
  import type { FieldErrors } from './validation.ts';

  interface Props {
    session: Session;
  }

  let { session }: Props = $props();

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
  const cooldown = new ResendCooldown();

  const resendDisabled = $derived(resendPending || cooldown.seconds > 0);

  $effect(() => () => cooldown.stop());

  function startOver(): void {
    verificationSent = false;
    resendSent = false;
    resendError = null;
    cooldown.stop();
  }

  async function handleResend(): Promise<void> {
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
</script>

{#if verificationSent}
  <div class="flex w-full max-w-sm flex-col gap-4" role="status">
    <p class="text-sm text-ink">Check your email for a verification link.</p>
    <p class="text-sm text-ink-soft">We sent a verification link to {email.trim()}.</p>

    <div role="alert">
      {#if resendError != null}
        <p class={ERROR_CLASS}>{resendError}</p>
      {/if}
    </div>

    <button type="button" class={AUTH_SECONDARY_BUTTON_CLASS} onclick={handleResend} disabled={resendDisabled}>
      {#if resendPending}
        Sending...
      {:else if cooldown.seconds > 0}
        Resend in {cooldown.seconds}s
      {:else}
        Resend verification email
      {/if}
    </button>

    {#if resendSent}
      <p class={SUCCESS_CLASS}>Verification email sent. Check your inbox.</p>
    {/if}

    <div class="flex flex-wrap items-center gap-4 text-sm">
      <a class={LINK_CLASS} href="/login">Sign in</a>
      <button type="button" class={LINK_CLASS} onclick={startOver}>Wrong email? Start over</button>
    </div>
  </div>
{:else}
  <form class="flex w-full max-w-sm flex-col gap-4" novalidate onsubmit={handleSubmit}>
    <div class="flex flex-col gap-1">
      <label for="signup-name" class={LABEL_CLASS}>Name</label>
      <input
        id="signup-name"
        class={AUTH_INPUT_CLASS}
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
        class={AUTH_INPUT_CLASS}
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

    <PasswordField
      idPrefix="signup-password"
      label="Password"
      autocomplete="new-password"
      bind:value={password}
      error={fieldErrors.password}
      hint="10 to 128 characters."
    />

    <PasswordField
      idPrefix="signup-confirm"
      label="Confirm password"
      autocomplete="new-password"
      bind:value={confirmPassword}
      error={fieldErrors.confirmPassword}
    />

    <div class="flex flex-col gap-1">
      <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          class="size-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"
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
      <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          class="size-5 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"
          bind:checked={tosAccepted}
          aria-invalid={fieldErrors.tosAccepted != null}
          aria-describedby={fieldErrors.tosAccepted != null ? 'signup-tos-error' : undefined}
        />
        <span>
          I agree to the
          <a
            class="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"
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

    <button type="submit" class={AUTH_PRIMARY_BUTTON_CLASS} disabled={pending}>
      {pending ? 'Creating account...' : 'Create account'}
    </button>
  </form>
{/if}
