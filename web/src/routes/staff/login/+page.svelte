<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { safeNext } from '../../../lib/auth/safe-next.ts';
  import StaffLoginForm from '../../../lib/staff/StaffLoginForm.svelte';
  import { staffSession } from '../../../lib/staff/staff-session.svelte.ts';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../../lib/ui/ui-classes.ts';

  const next = $derived(safeNext(page.url.searchParams.get('next')));

  $effect(() => {
    if (staffSession.status === 'authenticated') {
      void goto(next);
    }
  });
</script>

<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Staff</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Staff sign in</h1>
  </header>
  <StaffLoginForm session={staffSession} />
</main>
