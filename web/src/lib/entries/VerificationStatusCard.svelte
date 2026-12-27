<script lang="ts">
  import {
    BADGE_BASE_CLASS,
    BADGE_DANGER_CLASS,
    BADGE_SUCCESS_CLASS,
    BADGE_WARN_CLASS,
    CARD_CLASS,
  } from '../ui/ui-classes.ts';
  import { formatInstant } from './format-instant.ts';
  import type { VerificationView } from './entry-types.ts';

  interface Props {
    verification: VerificationView;
  }

  let { verification }: Props = $props();

  let heading = $state<HTMLHeadingElement | null>(null);

  export function focus(): void {
    heading?.focus();
  }

  const view = $derived.by(() => {
    if (verification.verificationStatus === 'VERIFIED') {
      return { title: 'Verified', badge: BADGE_SUCCESS_CLASS };
    }

    if (verification.verificationStatus === 'REJECTED') {
      return { title: 'Rejected', badge: BADGE_DANGER_CLASS };
    }

    return verification.hasDocument
      ? { title: 'Submitted, awaiting review', badge: BADGE_WARN_CLASS }
      : { title: 'Document needed', badge: BADGE_WARN_CLASS };
  });
</script>

<section class="{CARD_CLASS} flex flex-col gap-2" aria-labelledby="verification-status-heading">
  <div class="flex flex-wrap items-center gap-2">
    <h2
      id="verification-status-heading"
      class="text-base font-semibold focus:outline-none"
      tabindex="-1"
      bind:this={heading}
    >
      Bib check
    </h2>
    <p class="{BADGE_BASE_CLASS} {view.badge}">{view.title}</p>
  </div>

  {#if verification.verificationStatus === 'VERIFIED'}
    <p class="text-sm">
      Staff checked your document{#if verification.reviewedAt != null}{' on '}{formatInstant(
          verification.reviewedAt,
        )}{/if}. Your entry is verified.
    </p>
  {:else if verification.verificationStatus === 'REJECTED'}
    <p class="text-sm">
      Staff could not accept your document{#if verification.reviewedAt != null}{' on '}{formatInstant(
          verification.reviewedAt,
        )}{/if}.
    </p>
    {#if verification.rejectionReason != null}
      <p class="text-sm"><strong>Reason:</strong> {verification.rejectionReason}</p>
    {/if}
    <p class="text-sm text-ink-soft">Upload a new document below and we will check it again.</p>
  {:else if verification.hasDocument}
    <p class="text-sm">
      We got your document{#if verification.submittedAt != null}{' on '}{formatInstant(verification.submittedAt)}{/if}.
      Staff have not checked it yet.
    </p>
  {:else}
    <p class="text-sm">
      Upload a photo or PDF of your race bib or your entry confirmation. Staff use it to check you are racing.
    </p>
  {/if}

  {#if verification.bibNumber != null}
    <p class="text-sm text-ink-soft">Bib number: {verification.bibNumber}</p>
  {/if}
</section>
