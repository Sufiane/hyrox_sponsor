<script lang="ts">
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import type { StaffProofItem } from './staff-proof-types.ts';

  interface Props {
    items: StaffProofItem[];
    pendingTotal: number;
    selectedAuctionId: string | null;
    onSelect: (auctionId: string) => void;
    now?: Date;
  }

  let { items, pendingTotal, selectedAuctionId, onSelect, now = new Date() }: Props = $props();

  const BYTES_PER_MB = 1_048_576;
  const MINUTE_MS = 60_000;
  const HOUR_MS = 3_600_000;
  const DAY_MS = 86_400_000;

  function waitingLabel(submittedAt: string): string {
    const elapsedMs = Math.max(0, now.getTime() - new Date(submittedAt).getTime());

    if (elapsedMs < HOUR_MS) {
      return `waiting ${Math.floor(elapsedMs / MINUTE_MS)}m`;
    }

    if (elapsedMs < DAY_MS) {
      return `waiting ${Math.floor(elapsedMs / HOUR_MS)}h`;
    }

    return `waiting ${Math.floor(elapsedMs / DAY_MS)}d`;
  }

  function sizeLabel(sizeBytes: number): string {
    return `${(sizeBytes / BYTES_PER_MB).toFixed(1)} MB`;
  }

  function choose(item: StaffProofItem): void {
    onSelect(item.auctionId);
  }
</script>

{#if items.length === 0}
  <p class="max-w-md text-sm text-slate-700">No proofs awaiting review.</p>
{:else}
  {#if pendingTotal > items.length}
    <p class="max-w-md text-sm text-slate-700">Showing {items.length} of {pendingTotal}</p>
  {/if}

  <ul class="flex max-w-md flex-col gap-3">
    {#each items as item (item.auctionId)}
      {@const isSelected = item.auctionId === selectedAuctionId}
      <li>
        <button
          type="button"
          aria-current={isSelected ? 'true' : undefined}
          onclick={() => choose(item)}
          class={`flex w-full flex-col gap-1 rounded border p-3 text-left text-slate-900 ${
            isSelected ? 'border-slate-900 bg-slate-100' : 'border-slate-300 bg-white'
          }`}
        >
          <span class="font-medium">{item.athleteName}</span>
          <span class="text-sm text-slate-700">
            {BODY_ZONE_LABELS[item.zone]}, {item.raceName}, {formatRaceDate(item.raceDate, 'UTC')}
          </span>
          <span class="text-sm text-slate-700">Bib {item.bibNumber ?? 'no bib'}</span>
          <span class="text-sm text-slate-700">
            {item.mediaKind} · {sizeLabel(item.sizeBytes)} · {waitingLabel(item.submittedAt)}
          </span>
          <span class="text-sm text-slate-700">Deadline {formatRaceDate(item.proofDeadlineAt, 'UTC')}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}
