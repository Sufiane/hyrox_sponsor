<script lang="ts">
  import type { PublicAuctionSummaryJson } from '@hyrox-sponsor/shared/public-auction';
  import { TOS_VERSION } from '@hyrox-sponsor/shared/tos-version';
  import { tick } from 'svelte';
  import type { BidderSession } from '../bidder/bidder-session.ts';
  import GuestCardCapture from '../bidder/GuestCardCapture.svelte';
  import {
    BANNER_DANGER_CLASS,
    BANNER_SUCCESS_CLASS,
    CARD_BOLD_CLASS,
    ERROR_CLASS,
    FOCUS_RING_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    LINK_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import type { AuctionPhase } from './auction-phase.ts';
  import type { BidApi, PlaceBidResponse } from './bid-api.ts';
  import { bidError } from './bid-errors.ts';
  import { formatCents, parseDollarsToCents } from './format-cents.ts';
  import { FALLBACK_CONSENT_LABEL, holdDisclosure, leadingNotice } from './hold-copy.ts';
  import type { BidStanding, OwnBidMemory } from './own-bid-memory.ts';

  interface Props {
    auction: PublicAuctionSummaryJson;
    phase: AuctionPhase;
    standing?: BidStanding;
    bidApi: BidApi;
    session: Pick<BidderSession, 'api' | 'tokenStore' | 'stripeLoader'>;
    memory: OwnBidMemory;
    onplaced: (response: PlaceBidResponse) => void;
    onrefresh: () => void;
    onreset?: () => void;
  }

  const MAX_BID_CENTS = 100_000_000;
  const CLOSED_NOTES: Record<Exclude<AuctionPhase, 'open'>, string> = {
    scheduled: 'Bidding has not opened yet.',
    closing: 'Bidding is closing. No new bids.',
    closed: 'Bidding is closed.',
  };

  let { auction, phase, standing = 'none', bidApi, session, memory, onplaced, onrefresh, onreset }: Props = $props();

  function initialCardReady(): boolean {
    return memory.isCardReady() && session.tokenStore.get() != null;
  }

  let cardReady = $state(initialCardReady());
  let amountText = $state('');
  let dirty = $state(false);
  let consent = $state(false);
  let pending = $state(false);
  let errorMessage = $state<string | null>(null);
  let validationMessage = $state<string | null>(null);
  let successMessage = $state<string | null>(null);
  let alertElement = $state<HTMLElement>();
  let statusElement = $state<HTMLElement>();

  const minimumCents = $derived(auction.minNextBidCents);
  const minimumText = $derived(minimumCents == null ? '' : formatCents(minimumCents).replace(/[$,]/g, ''));
  const enteredCents = $derived(parseDollarsToCents(amountText));
  const submitLabel = $derived(enteredCents == null ? 'Place bid' : `Place ${formatCents(enteredCents)} bid`);
  const disclosure = $derived(holdDisclosure(enteredCents ?? minimumCents ?? auction.floorPriceCents));
  const showError = $derived(errorMessage ?? validationMessage);

  $effect(() => {
    if (!dirty) {
      amountText = minimumText;
    }
  });

  async function focusStatus(): Promise<void> {
    await tick();
    statusElement?.focus();
  }

  async function focusAlert(): Promise<void> {
    await tick();
    alertElement?.focus();
  }

  function resetCard(): void {
    session.tokenStore.clear();
    memory.setCardReady(false);
    cardReady = false;
  }

  function switchBidder(): void {
    resetCard();
    memory.clear();
    errorMessage = null;
    successMessage = null;
    onreset?.();
  }

  function handleSaved(): void {
    memory.setCardReady(true);
    cardReady = true;
    errorMessage = null;
  }

  function useMinimum(): void {
    dirty = false;
    amountText = minimumText;
    validationMessage = null;
  }

  function validate(): number | null {
    if (enteredCents == null) {
      validationMessage = 'Enter a bid amount in dollars, like 130 or 130.50.';

      return null;
    }

    if (enteredCents > MAX_BID_CENTS) {
      validationMessage = 'The maximum bid is $1,000,000.';

      return null;
    }

    if (minimumCents != null && enteredCents < minimumCents) {
      validationMessage = `Your bid must be at least ${formatCents(minimumCents)}.`;

      return null;
    }

    return enteredCents;
  }

  async function submit(): Promise<void> {
    if (pending) {
      return;
    }

    errorMessage = null;
    validationMessage = null;
    successMessage = null;

    const amountCents = validate();

    if (amountCents == null) {
      await focusAlert();

      return;
    }

    const token = session.tokenStore.get();

    if (token == null) {
      resetCard();
      errorMessage = bidError('bidder_token_required', 401).message;
      await focusAlert();

      return;
    }

    pending = true;

    const result = await bidApi.placeBid({
      auctionId: auction.id,
      amountCents,
      token,
      fallbackTosVersion: consent ? TOS_VERSION : null,
    });

    pending = false;

    if (result.ok) {
      memory.setBid(auction.id, { amountCents: result.value.amountCents, placedAt: result.value.placedAt });
      dirty = false;
      successMessage = `Bid placed. ${leadingNotice(result.value.amountCents)}`;
      onplaced(result.value);
      await focusStatus();

      return;
    }

    const failure = bidError(result.code, result.status);

    errorMessage = failure.message;

    if (failure.kind === 'needs_card') {
      resetCard();
    }

    if (failure.kind === 'refresh') {
      onrefresh();
    }

    await focusAlert();
  }
</script>

<section aria-labelledby="bid-heading" class="{CARD_BOLD_CLASS} flex flex-col gap-4">
  <h2 id="bid-heading" class="text-lg font-black tracking-tight uppercase">Place a bid</h2>

  {#if phase !== 'open'}
    <p class="text-sm text-ink-soft">{CLOSED_NOTES[phase]}</p>
  {:else}
    {#if !cardReady}
      <div class="flex flex-col gap-3">
        <p class="text-sm">
          Add your email and a card to bid. Saving a card does not charge it. Your card is only held when you place a
          bid.
        </p>
        <GuestCardCapture
          api={session.api}
          stripeLoader={session.stripeLoader}
          tokenStore={session.tokenStore}
          onsaved={handleSaved}
        />
      </div>
    {:else}
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <span>Bidding with your saved card</span>
        <button type="button" class="inline-flex min-h-11 items-center {LINK_CLASS}" onclick={switchBidder}>
          Not you? Use another email
        </button>
      </div>

      {#if standing === 'leading'}
        <p class={BANNER_SUCCESS_CLASS}>You hold the high bid. You can bid again if someone outbids you.</p>
      {:else}
        <form
          class="flex flex-col gap-4"
          novalidate
          aria-busy={pending}
          onsubmit={(event: SubmitEvent): void => {
            event.preventDefault();
            void submit();
          }}
        >
          <div class="flex flex-col gap-1">
            <label for="bid-amount" class={LABEL_CLASS}>Your bid (USD)</label>
            <div class="flex gap-2">
              <input
                id="bid-amount"
                class="{INPUT_CLASS} min-h-11 min-w-0 flex-1 text-base"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                aria-invalid={validationMessage != null}
                aria-describedby={showError == null ? 'bid-hint' : 'bid-hint bid-error'}
                bind:value={amountText}
                oninput={() => {
                  dirty = true;
                  validationMessage = null;
                }}
                disabled={pending}
              />
              <button
                type="button"
                class="{SECONDARY_BUTTON_CLASS} min-h-11"
                onclick={useMinimum}
                disabled={pending || minimumCents == null}
              >
                Bid minimum
              </button>
            </div>
            <p id="bid-hint" class={HINT_CLASS}>
              {#if minimumCents != null}
                Minimum {formatCents(minimumCents)}. The minimum rises as bids come in.
              {:else}
                Enter your bid in dollars.
              {/if}
            </p>
          </div>

          <div
            role="group"
            aria-labelledby="hold-heading"
            class="flex flex-col gap-2 border-2 border-ink bg-surface-muted p-3"
          >
            <h3 id="hold-heading" class="text-base font-black">{disclosure.heading}</h3>
            {#each disclosure.lines as line (line)}
              <p class="text-sm">{line}</p>
            {/each}
            <p class="text-sm"><a class="{LINK_CLASS} inline-flex min-h-11 items-center" href="/terms">Terms</a></p>
          </div>

          <label class="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              class="mt-0.5 size-5 shrink-0 accent-pitch {FOCUS_RING_CLASS}"
              bind:checked={consent}
              disabled={pending}
            />
            <span>{FALLBACK_CONSENT_LABEL}</span>
          </label>

          <button class="{PRIMARY_BUTTON_CLASS} min-h-11 text-base" type="submit" disabled={pending}>
            {pending ? 'Placing bid…' : submitLabel}
          </button>
        </form>
      {/if}
    {/if}

    {#if showError != null}
      <p
        id="bid-error"
        role="alert"
        tabindex="-1"
        bind:this={alertElement}
        class="{validationMessage != null ? ERROR_CLASS : BANNER_DANGER_CLASS} focus:outline-none"
      >
        {showError}
      </p>
    {/if}

    <p
      role="status"
      tabindex="-1"
      bind:this={statusElement}
      class="{successMessage == null ? 'sr-only' : BANNER_SUCCESS_CLASS} focus:outline-none"
    >
      {successMessage}
    </p>
  {/if}
</section>
