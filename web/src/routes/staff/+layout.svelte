<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { staffSession } from '../../lib/staff/staff-session.svelte.ts';

  let { children }: { children: Snippet } = $props();

  onMount(() => {
    void staffSession.bootstrap();
  });
</script>

{@render children()}
