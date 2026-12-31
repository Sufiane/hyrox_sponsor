<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import ResetPasswordForm from '../../../lib/auth/ResetPasswordForm.svelte';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import { staffAuthErrorMessage } from '../../../lib/staff/staff-auth-errors.ts';
  import { StaffApiError } from '../../../lib/staff/staff-auth-types.ts';
  import { createStaffPasswordResetApi } from '../../../lib/staff/staff-password-reset-api.ts';

  const token = page.url.searchParams.get('token');
  const api = createStaffPasswordResetApi();

  function messageFor(error: unknown): string {
    return error instanceof StaffApiError
      ? staffAuthErrorMessage(error.code, error.status)
      : staffAuthErrorMessage('request_failed');
  }

  function isInvalidToken(error: unknown): boolean {
    return error instanceof StaffApiError && error.code === 'password_reset_token_invalid';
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
  <PageHeader variant="hero" eyebrow="Staff" title="Reset password" />
  <ResetPasswordForm
    {token}
    confirm={api.confirm}
    {messageFor}
    {isInvalidToken}
    loginHref="/staff/login"
    forgotHref="/staff/forgot-password"
    idPrefix="staff-reset"
  />
</div>
