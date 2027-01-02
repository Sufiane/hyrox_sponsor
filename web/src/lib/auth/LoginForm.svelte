<script lang="ts">
  import {
    AUTH_INPUT_CLASS,
    AUTH_PRIMARY_BUTTON_CLASS,
    AUTH_SECONDARY_BUTTON_CLASS,
    ERROR_CLASS,
    LABEL_CLASS,
  } from './auth-classes.ts';
  import { BANNER_DANGER_CLASS, HINT_CLASS, LINK_CLASS, SUCCESS_CLASS } from '../ui/ui-classes.ts';
  import PasswordField from './PasswordField.svelte';
  import { ResendCooldown } from './resend-cooldown.svelte.ts';
  import { authErrorMessage } from './auth-errors.ts';
  import { AuthApiError } from './auth-types.ts';
  import type { Session } from './session.svelte.ts';
  import { validateLogin } from './validation.ts';
  import type { FieldErrors } from './validation.ts';

  interface Props {
    session: Session;
    onsuccess?: () => void;
  }

  let { session, onsuccess }: Props = $props();

  let email = $state('');
  let password = $state('');
  let fieldErrors = $state<FieldErrors>({});
  let serverError = $state<string | null>(null);
  let pending = $state(false);
  let needsVerification = $state(false);
  let resendPending = $state(false);
  let resendSent = $state(false);
  let resendError = $state<string | null>(null);
  let lockedOut = $state(false);
  let credentialsRejected = $state(false);
  const cooldown = new ResendCooldown();
  const resendDisabled = $derived(resendPending || cooldown.seconds > 0);

  $effect(() => () => cooldown.stop());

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
    needsVerification = false;
    lockedOut = false;
    credentialsRejected = false;
    fieldErrors = validateLogin({ email, password });

    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    pending = true;

    try {
      await session.login(email.trim(), password);
      onsuccess?.();
    } catch (error) {
      serverError =
        error instanceof AuthApiError ? authErrorMessage(error.code, error.status) : authErrorMessage('request_failed');

      if (error instanceof AuthApiError) {
        needsVerification = error.code === 'email_not_verified';
        lockedOut = error.status === 429;
        credentialsRejected = error.code === 'invalid_credentials';
      }
    } finally {
      pending = false;
    }
  }
</script>

<form class="flex w-full max-w-sm flex-col gap-4" novalidate onsubmit={handleSubmit}>
  <div class="flex flex-col gap-1">
    <label for="login-email" class={LABEL_CLASS}>Email</label>
    <input
      id="login-email"
      class={AUTH_INPUT_CLASS}
      type="email"
      autocomplete="email"
      bind:value={email}
      aria-invalid={fieldErrors.email != null}
      aria-describedby={fieldErrors.email != null ? 'login-email-error' : undefined}
    />
    {#if fieldErrors.email != null}
      <p id="login-email-error" class={ERROR_CLASS}>{fieldErrors.email}</p>
    {/if}
  </div>

  <div class="flex flex-col gap-1">
    <PasswordField
      idPrefix="login-password"
      label="Password"
      autocomplete="current-password"
      bind:value={password}
      error={fieldErrors.password}
    />
    <a class="{LINK_CLASS} self-start text-sm" href="/forgot-password">Forgot password?</a>
  </div>

  <div role="alert" class="flex flex-col gap-2">
    {#if lockedOut}
      <div class={BANNER_DANGER_CLASS}>
        <p>Too many attempts. Wait a minute and try again.</p>
        <a class={LINK_CLASS} href="/forgot-password">Reset your password instead</a>
      </div>
    {:else if serverError != null}
      <p class={ERROR_CLASS}>{serverError}</p>
    {/if}
    {#if credentialsRejected}
      <p class={HINT_CLASS}>
        Forgot your password? <a class={LINK_CLASS} href="/forgot-password">Reset it</a>
      </p>
    {/if}
    {#if resendError != null}
      <p class={ERROR_CLASS}>{resendError}</p>
    {/if}
  </div>

  {#if needsVerification}
    <button
      type="button"
      class={AUTH_SECONDARY_BUTTON_CLASS}
      onclick={handleResend}
      disabled={resendDisabled || pending}
    >
      {#if resendPending}
        Sending...
      {:else if cooldown.seconds > 0}
        Resend in {cooldown.seconds}s
      {:else}
        Resend verification email
      {/if}
    </button>
  {/if}

  {#if resendSent}
    <p role="status" class={SUCCESS_CLASS}>Verification email sent. Check your inbox.</p>
  {/if}

  <button type="submit" class={AUTH_PRIMARY_BUTTON_CLASS} disabled={pending}>
    {pending ? 'Signing in...' : 'Sign in'}
  </button>
</form>
