<script lang="ts">
  import {
    AUTH_INPUT_CLASS,
    AUTH_PRIMARY_BUTTON_CLASS,
    AUTH_SECONDARY_BUTTON_CLASS,
    ERROR_CLASS,
    LABEL_CLASS,
  } from './auth-classes.ts';
  import { HINT_CLASS, LINK_CLASS, SUCCESS_CLASS } from '../ui/ui-classes.ts';
  import { ResendCooldown } from './resend-cooldown.svelte.ts';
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
  const cooldown = new ResendCooldown();

  $effect(() => () => cooldown.stop());

  async function send(): Promise<void> {
    serverError = null;
    pending = true;

    try {
      await request(email.trim());
      sent = true;
      cooldown.start();
    } catch (error) {
      serverError = messageFor(error);
    } finally {
      pending = false;
    }
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    fieldErrors = validateForgotPassword({ email });

    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    await send();
  }
</script>

<div class="flex w-full max-w-sm flex-col gap-4">
  {#if sent}
    <p role="status" class={SUCCESS_CLASS}>If an account exists for that email, we sent a reset link.</p>
    <p class={HINT_CLASS}>Didn't get it? Check spam or try again.</p>

    <div role="alert">
      {#if serverError != null}
        <p class={ERROR_CLASS}>{serverError}</p>
      {/if}
    </div>

    <button type="button" class={AUTH_SECONDARY_BUTTON_CLASS} onclick={send} disabled={pending || cooldown.seconds > 0}>
      {#if pending}
        Sending...
      {:else if cooldown.seconds > 0}
        Send again in {cooldown.seconds}s
      {:else}
        Send again
      {/if}
    </button>
  {:else}
    <form class="flex flex-col gap-4" novalidate onsubmit={handleSubmit}>
      <p class="text-sm text-ink-soft">Enter your email and we will send you a link to choose a new password.</p>

      <div class="flex flex-col gap-1">
        <label for="{idPrefix}-email" class={LABEL_CLASS}>Email</label>
        <input
          id="{idPrefix}-email"
          class={AUTH_INPUT_CLASS}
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

      <button type="submit" class={AUTH_PRIMARY_BUTTON_CLASS} disabled={pending}>
        {pending ? 'Sending...' : 'Send reset link'}
      </button>
    </form>
  {/if}

  <a class="{LINK_CLASS} text-sm" href={loginHref}>Back to sign in</a>
</div>
