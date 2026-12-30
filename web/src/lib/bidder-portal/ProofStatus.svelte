<script lang="ts">
  import type { BidderProofJson, BidderStanding } from '@hyrox-sponsor/shared/bidder-portal';
  import { CARD_CLASS } from '../ui/ui-classes.ts';
  import { formatPortalDate, formatPortalDateTime } from './format-portal-date.ts';
  import { proofCopy } from './standing-copy.ts';

  interface Props {
    proof: BidderProofJson;
    standing?: BidderStanding;
  }

  let { proof, standing }: Props = $props();

  const NOT_SUBMITTED = {
    label: 'No proof submitted',
    hint: 'The athlete did not submit proof in time, so your hold was released and you were refunded.',
  };

  const notSubmitted = $derived(proof.state === 'none' && standing === 'refunded');
  const stateCopy = $derived(proofCopy(proof.state));
  const copy = $derived(notSubmitted ? { ...stateCopy, ...NOT_SUBMITTED } : stateCopy);
  const mediaText = $derived(proof.mediaKind === 'VIDEO' ? 'video' : 'photo');
  const detail = $derived.by((): string | null => {
    if (notSubmitted) {
      return null;
    }

    if (proof.state === 'none') {
      return proof.deadlineAt == null ? null : `Due by ${formatPortalDateTime(proof.deadlineAt)}.`;
    }

    if (proof.state === 'approved' && proof.reviewedAt != null) {
      return `Approved on ${formatPortalDate(proof.reviewedAt)}.`;
    }

    if (proof.state === 'rejected') {
      return proof.reviewedAt == null ? null : `Rejected on ${formatPortalDate(proof.reviewedAt)}.`;
    }

    if (proof.submittedAt != null) {
      return `Received on ${formatPortalDate(proof.submittedAt)} (${mediaText}).`;
    }

    return null;
  });
</script>

<section aria-labelledby="proof-heading" class="{CARD_CLASS} flex flex-col gap-2">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 id="proof-heading" class="text-lg font-black tracking-tight uppercase">Proof</h2>
    <span class={copy.badgeClass}>{copy.label}</span>
  </div>
  <p class="text-sm">{copy.hint}</p>
  {#if detail != null}
    <p class="text-sm text-ink-soft">{detail}</p>
  {/if}
</section>
