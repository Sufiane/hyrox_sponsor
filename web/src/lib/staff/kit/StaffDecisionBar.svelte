<script lang="ts">
  import type { ApiResult } from '../../results/api-result.ts';
  import { ERROR_CLASS, HINT_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../ui/ui-classes.ts';
  import StaffConfirmDialog from './StaffConfirmDialog.svelte';

  interface Props {
    resetKey: string;
    noun: string;
    approve: () => Promise<ApiResult<undefined>>;
    reject: (reason: string) => Promise<ApiResult<undefined>>;
    staleCodes: ReadonlySet<string>;
    errorMessage: (code: string, status?: number) => string;
    onReviewed: (outcome: 'approved' | 'rejected') => void;
    onStale: (code: string) => void;
  }

  let { resetKey, noun, approve, reject, staleCodes, errorMessage, onReviewed, onStale }: Props = $props();

  const REASON_MAX = 500;

  let approveArmed = $state(false);
  let rejectOpen = $state(false);
  let busy = $state(false);
  let actionError = $state<string | null>(null);

  async function run(request: () => Promise<ApiResult<undefined>>, outcome: 'approved' | 'rejected'): Promise<void> {
    busy = true;
    actionError = null;

    try {
      const result = await request();

      if (result.ok) {
        rejectOpen = false;
        onReviewed(outcome);
      } else if (staleCodes.has(result.code)) {
        rejectOpen = false;
        onStale(result.code);
      } else {
        actionError = errorMessage(result.code, result.status);
      }
    } catch {
      actionError = errorMessage('request_failed');
    } finally {
      busy = false;
      approveArmed = false;
    }
  }

  function handleApprove(): void {
    if (busy) {
      return;
    }

    if (!approveArmed) {
      approveArmed = true;
      actionError = null;

      return;
    }

    void run(approve, 'approved');
  }

  function openReject(): void {
    approveArmed = false;
    actionError = null;
    rejectOpen = true;
  }

  function closeReject(): void {
    rejectOpen = false;
    actionError = null;
  }

  $effect(() => {
    void resetKey;
    approveArmed = false;
    rejectOpen = false;
    actionError = null;
  });
</script>

<div class="flex flex-col gap-2">
  <div class="flex flex-wrap items-center gap-2">
    <button type="button" class={PRIMARY_BUTTON_CLASS} disabled={busy} onclick={handleApprove}>
      {approveArmed ? 'Confirm approve' : 'Approve'}
    </button>
    {#if approveArmed}
      <button type="button" class={SECONDARY_BUTTON_CLASS} disabled={busy} onclick={() => (approveArmed = false)}>
        Cancel
      </button>
    {:else}
      <button type="button" class={SECONDARY_BUTTON_CLASS} disabled={busy} onclick={openReject}>Reject</button>
    {/if}
  </div>
  <p aria-live="polite" class={approveArmed ? HINT_CLASS : 'sr-only'}>
    {approveArmed ? `Press Confirm approve again to approve this ${noun}.` : ''}
  </p>
  {#if actionError != null && !rejectOpen}
    <p role="alert" class={ERROR_CLASS}>{actionError}</p>
  {/if}
</div>

<StaffConfirmDialog
  open={rejectOpen}
  title={`Reject this ${noun}`}
  consequence="The athlete will see this reason and can resubmit."
  confirmLabel={`Reject ${noun}`}
  tone="destructive"
  notes={{ label: 'Reason for rejection', required: true, max: REASON_MAX }}
  {busy}
  error={rejectOpen ? actionError : null}
  onConfirm={(reason) => void run(() => reject(reason), 'rejected')}
  onCancel={closeReject}
/>
