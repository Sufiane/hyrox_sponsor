<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import { onMount, tick } from 'svelte';
  import { remainingMs } from '../auctions/auction-clock.ts';
  import Countdown from '../auctions/Countdown.svelte';
  import { formatCents } from '../auctions/format-cents.ts';
  import {
    BANNER_DANGER_CLASS,
    BANNER_WARN_CLASS,
    CARD_BOLD_CLASS,
    EYEBROW_CLASS,
    HERO_CLASS,
    LINK_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import { formatDeadline } from './format-deadline.ts';
  import { FAILED_COPY, FAILED_GUIDANCE, NOTICE_COPY } from './payment-recovery-copy.ts';
  import type { FailedKind, NoticePhase } from './payment-recovery-copy.ts';
  import { recoveryProblem } from './payment-recovery-errors.ts';
  import type { PaymentRecoveryApi } from './payment-recovery-api.ts';
  import type { PaymentConfirmer, PaymentConfirmLoader } from './stripe-confirm.ts';

  type Phase = NoticePhase | 'ready' | 'confirming' | 'failed';

  interface Summary {
    raceName: string;
    zoneLabel: string;
    amount: string;
    deadlineAt: string;
    deadline: string;
  }

  interface Props {
    token: string;
    api: PaymentRecoveryApi;
    confirmLoader: PaymentConfirmLoader;
    now?: () => number;
    timeZone?: string;
  }

  const EXPIRY_CHECK_MS = 1000;
  const ALERT_PHASES: readonly Phase[] = ['failed', 'invalid', 'retry'];
  const CHECK_AGAIN_PHASES: readonly Phase[] = ['expired', 'busy'];
  const RETRY_PHASES: readonly Phase[] = ['throttled', 'retry'];

  let { token, api, confirmLoader, now = Date.now, timeZone }: Props = $props();

  let phase = $state<Phase>('loading');
  let failedKind = $state<FailedKind>('unavailable');
  let summary = $state<Summary | null>(null);
  let heading = $state<HTMLHeadingElement>();

  let confirmer: PaymentConfirmer | null = null;
  let clientSecret = '';
  let paymentMethodId = '';
  let previousPhase: Phase | null = null;
  let settled = false;

  const copy = $derived(phase in NOTICE_COPY ? NOTICE_COPY[phase as NoticePhase] : null);
  const title = $derived(copy?.heading ?? (phase === 'failed' ? 'Payment not completed' : 'Confirm your payment'));
  const showDetails = $derived(phase === 'ready' || phase === 'confirming' || phase === 'failed');
  const isAlert = $derived(ALERT_PHASES.includes(phase));

  async function open(): Promise<void> {
    phase = 'loading';

    const [result, loaded] = await Promise.all([
      api.openSession(token),
      confirmLoader().then(
        (loadedConfirmer) => ({ confirmer: loadedConfirmer, failed: false }),
        () => ({ confirmer: null, failed: true }),
      ),
    ]);

    if (!result.ok) {
      phase = recoveryProblem(result.status);

      return;
    }

    if (loaded.failed) {
      phase = 'retry';

      return;
    }

    if (loaded.confirmer == null) {
      phase = 'unconfigured';

      return;
    }

    confirmer = loaded.confirmer;
    clientSecret = result.value.clientSecret;
    paymentMethodId = result.value.paymentMethodId;
    summary = {
      raceName: result.value.raceName,
      zoneLabel: BODY_ZONE_LABELS[result.value.zone as BodyZone] ?? result.value.zone,
      amount: formatCents(result.value.amountCents),
      deadlineAt: result.value.deadlineAt,
      deadline: formatDeadline(result.value.deadlineAt, { timeZone }),
    };
    phase = 'ready';
  }

  function deadlinePassed(): boolean {
    return summary != null && remainingMs(summary.deadlineAt, now(), 0) <= 0;
  }

  async function confirm(): Promise<void> {
    if ((phase !== 'ready' && phase !== 'failed') || confirmer == null) {
      return;
    }

    if (deadlinePassed()) {
      phase = 'expired';

      return;
    }

    phase = 'confirming';

    const result = await confirmer.confirm(clientSecret, paymentMethodId);

    if (result.ok) {
      phase = 'submitted';
    } else if (result.kind === 'closed') {
      phase = 'closed';
    } else if (deadlinePassed()) {
      phase = 'expired';
    } else {
      failedKind = result.kind;
      phase = 'failed';
    }
  }

  onMount(() => {
    void open();
  });

  $effect(() => {
    const current = phase;

    if (settled && previousPhase !== current && current !== 'confirming' && current !== 'loading') {
      void tick().then(() => heading?.focus());
    }

    if (current !== 'loading') {
      settled = true;
    }

    previousPhase = current;
  });

  $effect(() => {
    const deadlineAt = summary?.deadlineAt;

    if ((phase !== 'ready' && phase !== 'failed') || deadlineAt == null) {
      return;
    }

    const handle = setInterval(() => {
      if (remainingMs(deadlineAt, now(), 0) <= 0) {
        phase = 'expired';
      }
    }, EXPIRY_CHECK_MS);

    return () => clearInterval(handle);
  });
</script>

<section class="flex flex-col gap-4" aria-busy={phase === 'loading' || phase === 'confirming'}>
  <header class="{HERO_CLASS} flex flex-col gap-3">
    <p class={EYEBROW_CLASS}>Payment</p>
    <h1 bind:this={heading} tabindex="-1" class="text-2xl leading-tight font-black sm:text-3xl">{title}</h1>
    {#if showDetails && summary != null}
      <Countdown targetIso={summary.deadlineAt} offsetMs={0} label="Time left to confirm" {now} />
    {/if}
  </header>

  {#if showDetails && summary != null}
    <dl class="{CARD_BOLD_CLASS} grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 text-sm">
      <dt class="font-medium text-ink-soft">Race</dt>
      <dd class="text-right font-bold">{summary.raceName}</dd>
      <dt class="font-medium text-ink-soft">Spot</dt>
      <dd class="text-right font-bold">{summary.zoneLabel}</dd>
      <dt class="font-medium text-ink-soft">Deadline</dt>
      <dd class="text-right font-bold">{summary.deadline}</dd>
      <dt class="self-center font-medium text-ink-soft">Amount</dt>
      <dd class="text-right text-2xl font-black tabular-nums">{summary.amount}</dd>
    </dl>

    {#if phase === 'failed'}
      <div class="{BANNER_DANGER_CLASS} flex flex-col gap-1" role="alert">
        <p class="font-bold">{FAILED_COPY[failedKind]}</p>
        <p>You can try again until {summary.deadline}. {FAILED_GUIDANCE}</p>
      </div>
    {/if}

    <button
      class="{PRIMARY_BUTTON_CLASS} min-h-11 w-full"
      type="button"
      aria-disabled={phase === 'confirming' ? 'true' : undefined}
      aria-busy={phase === 'confirming'}
      onclick={(): void => void confirm()}
    >
      {#if phase === 'confirming'}
        Confirming with your bank...
      {:else if phase === 'failed'}
        Try again
      {:else}
        Confirm payment {summary.amount}
      {/if}
    </button>
  {:else if copy != null}
    <div
      class="{isAlert ? BANNER_DANGER_CLASS : BANNER_WARN_CLASS} flex flex-col gap-3 p-4"
      role={isAlert ? 'alert' : 'status'}
    >
      <p>{copy.body}</p>
    </div>

    {#if CHECK_AGAIN_PHASES.includes(phase) || RETRY_PHASES.includes(phase)}
      <button class="{SECONDARY_BUTTON_CLASS} min-h-11 w-full" type="button" onclick={(): void => void open()}>
        {CHECK_AGAIN_PHASES.includes(phase) ? 'Check again' : 'Try again'}
      </button>
    {/if}

    {#if phase === 'closed'}
      <a class="{LINK_CLASS} inline-flex min-h-11 items-center self-start text-sm font-medium" href="/auctions">
        Browse auctions
      </a>
    {/if}
  {/if}
</section>
