<script lang="ts">
  let { onsaved }: { onsaved?: () => void } = $props();
</script>

<div data-testid="capture-stub">
  <button type="button" onclick={() => onsaved?.()}>save card stub</button>
</div>
