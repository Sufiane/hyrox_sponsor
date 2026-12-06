<script lang="ts">
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { deadlineLabel } from './deadline-label.ts';
  import type { ProofApi } from './proof-api.ts';
  import type { OwnProof, ProofReviewStatus } from './proof-types.ts';
  import ProofUploadForm from './ProofUploadForm.svelte';

  interface Props {
    items: OwnProof[];
    api: ProofApi;
    onChanged: () => void;
    now?: Date;
  }

  let { items, api, onChanged, now = new Date() }: Props = $props();

  const BADGES: Record<ProofReviewStatus | 'NONE', { label: string; classes: string }> = {
    NONE: { label: 'Proof needed', classes: 'bg-amber-100 text-amber-900' },
    PENDING: { label: 'Awaiting review', classes: 'bg-slate-100 text-slate-800' },
    REJECTED: { label: 'Rejected', classes: 'bg-red-100 text-red-800' },
    APPROVED: { label: 'Approved', classes: 'bg-green-100 text-green-900' },
  };

  function hasStarted(item: OwnProof): boolean {
    return new Date(item.raceDate).getTime() <= now.getTime();
  }

  function canUpload(item: OwnProof, passed: boolean): boolean {
    return item.outcome === 'AWAITING_PROOF' && !passed && hasStarted(item) && item.proof?.status !== 'APPROVED';
  }

  function formatAmountCents(amountCents: number): string {
    return `$${(amountCents / 100).toFixed(2)}`;
  }

  function forfeitedLabel(item: OwnProof): string {
    if (item.processingFeeCents == null) {
      return 'Refunded';
    }

    return `Refunded — ${formatAmountCents(item.processingFeeCents)} processing fee retained`;
  }

  function badgeFor(item: OwnProof): { label: string; classes: string } {
    if (item.outcome === 'FORFEITED_FEE') {
      return { label: forfeitedLabel(item), classes: 'bg-slate-100 text-slate-800' };
    }

    return BADGES[item.proof?.status ?? 'NONE'];
  }
</script>

{#if items.length === 0}
  <p class="max-w-md text-sm text-slate-700">
    No proof is due right now. Sponsorships you win appear here after the race.
  </p>
{:else}
  <ul class="flex flex-col gap-4">
    {#each items as item (item.auctionId)}
      {@const deadline = deadlineLabel(item.proofDeadlineAt, now)}
      {@const badge = badgeFor(item)}
      <li class="flex max-w-md flex-col gap-3 rounded border border-slate-300 p-4 text-slate-900">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="font-medium">{BODY_ZONE_LABELS[item.zone]}</h2>
            <p class="text-sm text-slate-700">{item.raceName}, {formatRaceDate(item.raceDate, 'UTC')}</p>
          </div>
          <span class={`rounded px-2 py-0.5 text-sm font-medium ${badge.classes}`}>{badge.label}</span>
        </div>

        <p class={`text-sm ${deadline.passed ? 'text-red-700' : 'text-slate-900'}`}>{deadline.text}</p>

        {#if item.proof?.status === 'REJECTED'}
          <p class="text-sm">
            Reason: {item.proof.rejectionReason ?? 'No reason given.'}
            {#if !deadline.passed}Upload a new file to try again.{/if}
          </p>
        {/if}

        {#if !hasStarted(item) && item.proof?.status !== 'APPROVED'}
          <p class="text-sm text-slate-700">
            Uploads open at race start, {formatRaceDate(item.raceDate, 'UTC')}.
          </p>
        {/if}

        {#if item.proof?.status === 'PENDING' && canUpload(item, deadline.passed)}
          <p class="text-sm text-slate-700">Uploading a new file replaces the one under review.</p>
        {/if}

        {#if canUpload(item, deadline.passed)}
          <ProofUploadForm auctionId={item.auctionId} {api} onSubmitted={onChanged} />
        {/if}
      </li>
    {/each}
  </ul>
{/if}
