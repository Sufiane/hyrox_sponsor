<script lang="ts">
  import { page } from '$app/state';
  import VerifyEmailPanel from '../../lib/auth/VerifyEmailPanel.svelte';
  import { session } from '../../lib/auth/session.svelte.ts';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../lib/ui/ui-classes.ts';

  const token = $derived(page.url.searchParams.get('token'));
</script>

<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Verify email</h1>
  </header>
  <VerifyEmailPanel {session} {token} />
</main>
