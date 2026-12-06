<script lang="ts">
  import { page } from '$app/state';
  import VerifyEmailPanel from '../../lib/auth/VerifyEmailPanel.svelte';
  import { session } from '../../lib/auth/session.svelte.ts';

  const token = $derived(page.url.searchParams.get('token'));
</script>

<main class="mx-auto flex max-w-sm flex-col gap-6 p-6">
  <h1 class="text-lg font-semibold text-slate-900">Verify email</h1>
  <VerifyEmailPanel {session} {token} />
</main>
