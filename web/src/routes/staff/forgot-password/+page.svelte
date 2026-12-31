<script lang="ts">
  import ForgotPasswordForm from '../../../lib/auth/ForgotPasswordForm.svelte';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import { staffAuthErrorMessage } from '../../../lib/staff/staff-auth-errors.ts';
  import { StaffApiError } from '../../../lib/staff/staff-auth-types.ts';
  import { createStaffPasswordResetApi } from '../../../lib/staff/staff-password-reset-api.ts';

  const api = createStaffPasswordResetApi();

  function messageFor(error: unknown): string {
    return error instanceof StaffApiError
      ? staffAuthErrorMessage(error.code, error.status)
      : staffAuthErrorMessage('request_failed');
  }
</script>

<div class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <PageHeader variant="hero" eyebrow="Staff" title="Forgot password" />
  <ForgotPasswordForm request={api.request} {messageFor} loginHref="/staff/login" idPrefix="staff-forgot" />
</div>
