<script lang="ts">
  import {
    ERROR_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../auth/auth-classes.ts';
  import { authedStaffProofApi } from './authed-staff-proof-api.ts';
  import { staffProofErrorMessage } from './staff-proof-errors.ts';
  import type { StaffProofApi } from './staff-proof-api.ts';
  import type { StaffProofItem } from './staff-proof-types.ts';

  interface Props {
    item: StaffProofItem;
    api?: StaffProofApi;
    onReviewed: (outcome: 'approved' | 'rejected') => void;
    onStale: (code: string) => void;
  }

  let { item, api = authedStaffProofApi(), onReviewed, onStale }: Props = $props();

  const REASON_MAX = 500;
  const STALE_CODES = new Set([
    'proof_not_found',
    'proof_not_pending',
    'proof_not_awaiting',
    'proof_media_changed',
    'proof_review_conflict',
  ]);

  let approveArmed = $state(false);
  let reason = $state('');
  let actionError = $state<string | null>(null);
  let statusMessage = $state<string | null>(null);
  let pending = $state(false);

  let trimmedReason = $derived(reason.trim());
  let reasonError = $derived(
    trimmedReason === ''
      ? staffProofErrorMessage('rejection_reason_required')
      : trimmedReason.length > REASON_MAX
        ? staffProofErrorMessage('validation_failed')
        : null,
  );

  async function submitApprove(): Promise<void> {
    pending = true;
    actionError = null;
    statusMessage = null;

    try {
      const result = await api.approve(item.auctionId, item.mediaKey);

      if (result.ok) {
        statusMessage = 'Approved.';
        onReviewed('approved');
      } else if (STALE_CODES.has(result.code)) {
        onStale(result.code);
      } else {
        actionError = staffProofErrorMessage(result.code, result.status);
      }
    } catch {
      actionError = staffProofErrorMessage('request_failed');
    } finally {
      pending = false;
      approveArmed = false;
    }
  }

  async function submitReject(): Promise<void> {
    if (reasonError != null) {
      return;
    }

    pending = true;
    actionError = null;
    statusMessage = null;

    try {
      const result = await api.reject(item.auctionId, item.mediaKey, trimmedReason);

      if (result.ok) {
        statusMessage = 'Rejected.';
        onReviewed('rejected');
      } else if (STALE_CODES.has(result.code)) {
        onStale(result.code);
      } else {
        actionError = staffProofErrorMessage(result.code, result.status);
      }
    } catch {
      actionError = staffProofErrorMessage('request_failed');
    } finally {
      pending = false;
    }
  }

  async function handleApproveClick(): Promise<void> {
    if (pending) {
      return;
    }

    if (!approveArmed) {
      approveArmed = true;

      return;
    }

    await submitApprove();
  }

  $effect(() => {
    void item.auctionId;
    void item.mediaKey;
    approveArmed = false;
    reason = '';
    actionError = null;
    statusMessage = null;
  });
</script>

<div class="flex max-w-md flex-col gap-4">
  <div class="flex flex-wrap items-start gap-2">
    <button type="button" class={PRIMARY_BUTTON_CLASS} disabled={pending} onclick={handleApproveClick}>
      {approveArmed ? 'Approve?' : 'Approve'}
    </button>
    <button
      type="button"
      class={SECONDARY_BUTTON_CLASS}
      disabled={reasonError != null || pending}
      onclick={submitReject}
    >
      Reject
    </button>
  </div>

  <div class="flex flex-col gap-1">
    <label for="staff-reject-reason" class={LABEL_CLASS}>Reason for rejection</label>
    <textarea
      id="staff-reject-reason"
      class={INPUT_CLASS}
      bind:value={reason}
      maxlength={REASON_MAX}
      rows={3}
      aria-invalid={reasonError != null}
      aria-describedby={reasonError != null ? 'staff-reject-reason-error' : undefined}></textarea>
    {#if reasonError != null}
      <p id="staff-reject-reason-error" class={ERROR_CLASS}>{reasonError}</p>
    {/if}
  </div>

  {#if actionError != null}
    <p role="alert" class={ERROR_CLASS}>{actionError}</p>
  {/if}

  {#if statusMessage != null}
    <p role="status" class="text-sm text-slate-700">{statusMessage}</p>
  {/if}
</div>
