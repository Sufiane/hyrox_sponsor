<script lang="ts">
  import { AUTH_PRIMARY_BUTTON_CLASS, ERROR_CLASS } from './auth-classes.ts';
  import { BANNER_DANGER_CLASS, BANNER_SUCCESS_CLASS, LINK_CLASS } from '../ui/ui-classes.ts';
  import PasswordField from './PasswordField.svelte';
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
      <PasswordField
        idPrefix="{idPrefix}-password"
        label="New password"
        autocomplete="new-password"
        bind:value={password}
        error={fieldErrors.password}
        hint="10 to 128 characters."
      />

      <PasswordField
        idPrefix="{idPrefix}-confirm-password"
        label="Confirm new password"
        autocomplete="new-password"
        bind:value={confirmPassword}
        error={fieldErrors.confirmPassword}
      />

      <div role="alert">
        {#if serverError != null}
          <p class={ERROR_CLASS}>{serverError}</p>
        {/if}
      </div>

      <button type="submit" class={AUTH_PRIMARY_BUTTON_CLASS} disabled={pending}>
        {pending ? 'Updating...' : 'Update password'}
      </button>
    </form>
  {/if}
</div>
