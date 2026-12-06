<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { safeNext } from '../../../lib/auth/safe-next.ts';
  import StaffLoginForm from '../../../lib/staff/StaffLoginForm.svelte';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';

  const next = $derived(safeNext(page.url.searchParams.get('next')));

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      void goto(next);
    }
  });
</script>

<main class="mx-auto flex max-w-sm flex-col gap-6 p-6">
  <h1 class="text-lg font-semibold text-slate-900">Staff sign in</h1>
  <StaffLoginForm session={staffSession} />
</main>
