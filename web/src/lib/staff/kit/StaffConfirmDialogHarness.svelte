<script lang="ts">
  import StaffConfirmDialog from './StaffConfirmDialog.svelte';

  let open = $state(false);
</script>

<button type="button" onclick={() => (open = true)}>Open</button>
<StaffConfirmDialog
  {open}
  title="Confirm"
  consequence="This cannot be undone."
  confirmLabel="Do it"
  onConfirm={() => (open = false)}
  onCancel={() => (open = false)}
/>
