<script lang="ts">
  import '../app.css';
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { session } from '../lib/auth/session.svelte.ts';
  import AppShell from '../lib/shell/AppShell.svelte';

  let { children }: { children: Snippet } = $props();

  onMount(() => {
    void session.bootstrap();
  });
</script>

<AppShell>
  {@render children()}
</AppShell>
