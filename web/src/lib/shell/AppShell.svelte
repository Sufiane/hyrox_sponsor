<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { session } from '../auth/session.svelte.ts';
  import { staffSession } from '../staff/staff-session.svelte.ts';
  import { resolveNavMode } from './nav-model.ts';
  import SiteFooter from './SiteFooter.svelte';
  import SiteHeader from './SiteHeader.svelte';

  let { children }: { children: Snippet } = $props();

  const pathname = $derived(page.url.pathname);
  const mode = $derived(resolveNavMode(pathname, session.status, staffSession.status));
</script>

<div class="flex min-h-screen flex-col">
  <a
    href="#main-content"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-volt focus:px-4 focus:py-3 focus:text-sm focus:font-bold focus:text-pitch focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch"
  >
    Skip to main content
  </a>
  <SiteHeader {mode} {pathname} {session} {staffSession} {goto} />
  <main id="main-content" tabindex="-1" class="flex-1 focus:outline-none">
    {@render children()}
  </main>
  <SiteFooter />
</div>
