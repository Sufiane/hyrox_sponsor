<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import SignupForm from '../../lib/auth/SignupForm.svelte';
  import { safeNext } from '../../lib/auth/safe-next.ts';
  import { session } from '../../lib/auth/session.svelte.ts';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../lib/ui/ui-classes.ts';

  const next = $derived(safeNext(page.url.searchParams.get('next')));

  $effect(() => {
    if (session.status === 'authenticated') {
      void goto(next);
    }
  });
</script>

<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Create account</h1>
  </header>
  <SignupForm {session} />
  <p class="text-sm text-ink-soft">
    Already have an account?
    <a class={LINK_CLASS} href={`/login?next=${encodeURIComponent(next)}`}>Sign in</a>
  </p>
</main>
