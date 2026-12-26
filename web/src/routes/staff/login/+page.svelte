<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { safeNext } from '../../../lib/auth/safe-next.ts';
  import StaffLoginForm from '../../../lib/staff/StaffLoginForm.svelte';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';

  const next = $derived(safeNext(page.url.searchParams.get('next')));

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      void goto(next);
    }
  });
</script>

<div class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <PageHeader variant="hero" eyebrow="Staff" title="Staff sign in" />
  <StaffLoginForm session={staffSession} />
</div>
