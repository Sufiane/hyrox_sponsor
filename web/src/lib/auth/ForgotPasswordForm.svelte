<script lang="ts">
  import { ERROR_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS } from './auth-classes.ts';
  import { LINK_CLASS, SUCCESS_CLASS } from '../ui/ui-classes.ts';
  import { validateForgotPassword } from './validation.ts';
  import type { FieldErrors } from './validation.ts';

  interface Props {
    request: (email: string) => Promise<unknown>;
    messageFor: (error: unknown) => string;
    loginHref: string;
    idPrefix?: string;
  }

  let { request, messageFor, loginHref, idPrefix = 'forgot' }: Props = $props();

  let email = $state('');
  let fieldErrors = $state<FieldErrors>({});
  let serverError = $state<string | null>(null);
  let pending = $state(false);
  let sent = $state(false);

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    serverError = null;
    fieldErrors = validateForgotPassword({ email });

    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    pending = true;

    try {
      await request(email.trim());
      sent = true;
    } catch (error) {
      serverError = messageFor(error);
    } finally {
      pending = false;
    }
  }
</script>

<div class="flex w-full max-w-sm flex-col gap-4">
  {#if sent}
    <p role="status" class={SUCCESS_CLASS}>If an account exists for that email, we sent a reset link.</p>
  {:else}
    <form class="flex flex-col gap-4" novalidate onsubmit={handleSubmit}>
      <p class="text-sm text-ink-soft">Enter your email and we will send you a link to choose a new password.</p>

      <div class="flex flex-col gap-1">
        <label for="{idPrefix}-email" class={LABEL_CLASS}>Email</label>
        <input
          id="{idPrefix}-email"
          class={INPUT_CLASS}
          type="email"
          autocomplete="email"
          bind:value={email}
          aria-invalid={fieldErrors.email != null}
          aria-describedby={fieldErrors.email != null ? `${idPrefix}-email-error` : undefined}
        />
        {#if fieldErrors.email != null}
          <p id="{idPrefix}-email-error" class={ERROR_CLASS}>{fieldErrors.email}</p>
        {/if}
      </div>

      <div role="alert">
        {#if serverError != null}
          <p class={ERROR_CLASS}>{serverError}</p>
        {/if}
      </div>

      <button type="submit" class={PRIMARY_BUTTON_CLASS} disabled={pending}>
        {pending ? 'Sending...' : 'Send reset link'}
      </button>
    </form>
  {/if}

  <a class="{LINK_CLASS} text-sm" href={loginHref}>Back to sign in</a>
</div>
