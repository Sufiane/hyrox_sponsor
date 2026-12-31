<script lang="ts">
  import { ERROR_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS } from './auth-classes.ts';
  import { BANNER_DANGER_CLASS, BANNER_SUCCESS_CLASS, HINT_CLASS, LINK_CLASS } from '../ui/ui-classes.ts';
  import { validateResetPassword } from './validation.ts';
  import type { FieldErrors } from './validation.ts';

  interface Props {
    token: string | null;
    confirm: (token: string, password: string) => Promise<void>;
    messageFor: (error: unknown) => string;
    isInvalidToken: (error: unknown) => boolean;
    loginHref: string;
    forgotHref: string;
    idPrefix?: string;
  }

  let { token, confirm, messageFor, isInvalidToken, loginHref, forgotHref, idPrefix = 'reset' }: Props = $props();

  let password = $state('');
  let confirmPassword = $state('');
  let fieldErrors = $state<FieldErrors>({});
  let serverError = $state<string | null>(null);
  let pending = $state(false);
  let done = $state(false);
  let tokenRejected = $state(false);

  const linkInvalid = $derived(token == null || tokenRejected);

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (token == null) {
      return;
    }

    serverError = null;
    fieldErrors = validateResetPassword({ password, confirmPassword });

    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    pending = true;

    try {
      await confirm(token, password);
      password = '';
      confirmPassword = '';
      done = true;
    } catch (error) {
      if (isInvalidToken(error)) {
        tokenRejected = true;
      } else {
        serverError = messageFor(error);
      }
    } finally {
      pending = false;
    }
  }
</script>

<div class="flex w-full max-w-sm flex-col gap-4">
  {#if linkInvalid}
    <p role="alert" class={BANNER_DANGER_CLASS}>This reset link is invalid or has expired.</p>
    <a class="{LINK_CLASS} text-sm" href={forgotHref}>Request a new link</a>
  {:else if done}
    <p role="status" class={BANNER_SUCCESS_CLASS}>Password updated. Sign in with your new password.</p>
    <a class="{LINK_CLASS} text-sm" href={loginHref}>Sign in</a>
  {:else}
    <form class="flex flex-col gap-4" novalidate onsubmit={handleSubmit}>
      <div class="flex flex-col gap-1">
        <label for="{idPrefix}-password" class={LABEL_CLASS}>New password</label>
        <input
          id="{idPrefix}-password"
          class={INPUT_CLASS}
          type="password"
          autocomplete="new-password"
          bind:value={password}
          aria-invalid={fieldErrors.password != null}
          aria-describedby={fieldErrors.password != null ? `${idPrefix}-password-error` : `${idPrefix}-password-hint`}
        />
        <p id="{idPrefix}-password-hint" class={HINT_CLASS}>10 to 128 characters.</p>
        {#if fieldErrors.password != null}
          <p id="{idPrefix}-password-error" class={ERROR_CLASS}>{fieldErrors.password}</p>
        {/if}
      </div>

      <div class="flex flex-col gap-1">
        <label for="{idPrefix}-confirm-password" class={LABEL_CLASS}>Confirm new password</label>
        <input
          id="{idPrefix}-confirm-password"
          class={INPUT_CLASS}
          type="password"
          autocomplete="new-password"
          bind:value={confirmPassword}
          aria-invalid={fieldErrors.confirmPassword != null}
          aria-describedby={fieldErrors.confirmPassword != null ? `${idPrefix}-confirm-password-error` : undefined}
        />
        {#if fieldErrors.confirmPassword != null}
          <p id="{idPrefix}-confirm-password-error" class={ERROR_CLASS}>{fieldErrors.confirmPassword}</p>
        {/if}
      </div>

      <div role="alert">
        {#if serverError != null}
          <p class={ERROR_CLASS}>{serverError}</p>
        {/if}
      </div>

      <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={pending}>
        {pending ? 'Updating...' : 'Update password'}
      </button>
    </form>
  {/if}
</div>
