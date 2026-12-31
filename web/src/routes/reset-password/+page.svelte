<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import ResetPasswordForm from '../../lib/auth/ResetPasswordForm.svelte';
  import { createAuthApi } from '../../lib/auth/auth-api.ts';
  import { authErrorMessage } from '../../lib/auth/auth-errors.ts';
  import { AuthApiError } from '../../lib/auth/auth-types.ts';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../lib/ui/ui-classes.ts';

  const token = page.url.searchParams.get('token');
  const api = createAuthApi();

  function messageFor(error: unknown): string {
    return error instanceof AuthApiError
      ? authErrorMessage(error.code, error.status)
      : authErrorMessage('request_failed');
  }

  function isInvalidToken(error: unknown): boolean {
    return error instanceof AuthApiError && error.code === 'password_reset_token_invalid';
  }

  onMount(() => {
    if (token != null) {
      history.replaceState(history.state, '', page.url.pathname);
    }
  });
</script>

<svelte:head>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Reset password</h1>
  </header>
  <ResetPasswordForm
    {token}
    confirm={api.confirmPasswordReset}
    {messageFor}
    {isInvalidToken}
    loginHref="/login"
    forgotHref="/forgot-password"
  />
</div>
