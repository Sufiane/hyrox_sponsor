<script lang="ts">
  import { untrack } from 'svelte';
  import StaffSplitView from './StaffSplitView.svelte';

  interface Props {
    initialKey?: string | null;
    onBack?: () => void;
  }

  let { initialKey = null, onBack = () => undefined }: Props = $props();

  let selected = $state<string | null>(untrack(() => initialKey));
</script>

<button type="button" onclick={() => (selected = 'b')}>Pick b</button>
<button type="button" onclick={() => (selected = null)}>Clear</button>
<StaffSplitView hasSelection={selected != null} selectionKey={selected} detailLabel="Detail" listLabel="Queue" {onBack}>
  {#snippet list()}
    <p>The list</p>
  {/snippet}
  {#snippet detail()}
    <h2>Detail {selected}</h2>
  {/snippet}
</StaffSplitView>
