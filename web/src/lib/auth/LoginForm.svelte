<script lang="ts">
  import {
    ERROR_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from './auth-classes.ts';
  import { LINK_CLASS } from '../ui/ui-classes.ts';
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

  async function handleResend(): Promise<void> {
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

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    serverError = null;
    needsVerification = false;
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

      if (error instanceof AuthApiError && error.code === 'email_not_verified') {
        needsVerification = true;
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
      class={INPUT_CLASS}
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
    <label for="login-password" class={LABEL_CLASS}>Password</label>
    <input
      id="login-password"
      class={INPUT_CLASS}
      type="password"
      autocomplete="current-password"
      bind:value={password}
      aria-invalid={fieldErrors.password != null}
      aria-describedby={fieldErrors.password != null ? 'login-password-error' : undefined}
    />
    {#if fieldErrors.password != null}
      <p id="login-password-error" class={ERROR_CLASS}>{fieldErrors.password}</p>
    {/if}
    <a class="{LINK_CLASS} self-start text-sm" href="/forgot-password">Forgot password?</a>
  </div>

  <div role="alert">
    {#if serverError != null}
      <p class={ERROR_CLASS}>{serverError}</p>
    {/if}
    {#if resendError != null}
      <p class={ERROR_CLASS}>{resendError}</p>
    {/if}
  </div>

  {#if needsVerification && !resendSent}
    <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={handleResend} disabled={resendPending || pending}>
      {resendPending ? 'Sending...' : 'Resend verification email'}
    </button>
  {/if}

  {#if resendSent}
    <p role="status" class="text-sm text-success-ink">Verification email sent. Check your inbox.</p>
  {/if}

  <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={pending}>
    {pending ? 'Signing in...' : 'Sign in'}
  </button>
</form>
