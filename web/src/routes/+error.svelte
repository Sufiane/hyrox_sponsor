<script lang="ts">
  import { page } from '$app/state';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS, PRIMARY_BUTTON_ON_DARK_CLASS } from '../lib/ui/ui-classes.ts';

  const status = $derived(page.status);
  const notFound = $derived(status === 404);
  const serverFault = $derived(status >= 500);
  const heading = $derived(
    notFound ? 'Page not found' : serverFault ? 'Something went wrong' : 'We could not open that page',
  );
  const detail = $derived(
    notFound
      ? 'That page does not exist or has moved.'
      : serverFault
        ? 'This is on our side, not yours. Try again in a moment.'
        : (page.error?.message ?? 'Check the address and try again.'),
  );
</script>

<svelte:head>
  <title>{heading} | Hyrox Sponsor</title>
</svelte:head>

<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">
  <section class="{HERO_CLASS} flex flex-col gap-3" role={serverFault ? 'alert' : undefined}>
    <p class={EYEBROW_CLASS}>Error {status}</p>
    <h1 class="text-3xl font-black tracking-tight uppercase">{heading}</h1>
    <p class="max-w-md text-sm text-white/80">{detail}</p>
    <p class="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2">
      <a class="{PRIMARY_BUTTON_ON_DARK_CLASS} inline-flex min-h-11 items-center" href="/">Go to home</a>
      <a class="text-sm font-bold text-volt {LINK_CLASS}" href="/results">Browse races</a>
    </p>
  </section>
</div>
