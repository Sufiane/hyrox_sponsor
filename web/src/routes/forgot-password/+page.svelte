<script lang="ts">
  import ForgotPasswordForm from '../../lib/auth/ForgotPasswordForm.svelte';
  import { createAuthApi } from '../../lib/auth/auth-api.ts';
  import { authErrorMessage } from '../../lib/auth/auth-errors.ts';
  import { AuthApiError } from '../../lib/auth/auth-types.ts';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../lib/ui/ui-classes.ts';

  const api = createAuthApi();

  function messageFor(error: unknown): string {
    return error instanceof AuthApiError
      ? authErrorMessage(error.code, error.status)
      : authErrorMessage('request_failed');
  }
</script>

<div class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Forgot password</h1>
  </header>
  <ForgotPasswordForm request={api.requestPasswordReset} {messageFor} loginHref="/login" />
  <p class="text-sm text-ink-soft">
    No account?
    <a class={LINK_CLASS} href="/signup">Create one</a>
  </p>
</div>
