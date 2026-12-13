<script lang="ts">
  import { onMount } from 'svelte';
  import TrustBadge from './TrustBadge.svelte';
  import { factorLabel, signedPoints } from './trust-labels.ts';
  import type { TrustApi, TrustResponse } from './trust-api.ts';

  interface Props {
    api: TrustApi;
  }

  let { api }: Props = $props();

  let trust = $state<TrustResponse | null>(null);
  let failed = $state(false);
  let loading = $state(true);

  async function load(): Promise<void> {
    loading = true;
    failed = false;

    let result: Awaited<ReturnType<TrustApi['fetchTrust']>>;

    try {
      result = await api.fetchTrust();
    } catch {
      result = { ok: false, status: 502, code: 'request_failed' };
    }

    if (result.ok) {
      trust = result.value;
    } else {
      failed = true;
    }

    loading = false;
  }

  onMount(() => {
    void load();
  });
</script>

<section class="flex flex-col gap-4" aria-labelledby="trust-heading">
  <h2 id="trust-heading" class="text-base font-medium">Trust score</h2>

  {#if loading}
    <p role="status" class="text-sm text-slate-700">Loading your trust score...</p>
  {:else if failed}
    <p role="alert" class="text-sm text-red-700">We could not load your trust score.</p>
    <div>
      <button
        type="button"
        class="rounded bg-blue-700 px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        onclick={() => void load()}
      >
        Try again
      </button>
    </div>
  {:else if trust != null && trust.banned}
    <p role="status" class="text-sm text-red-700">
      Your account is restricted because of repeated strikes. Contact support if you think this is a mistake.
    </p>
  {:else if trust != null}
    <TrustBadge score={trust.score} band={trust.band} />
    <ul class="flex flex-col divide-y divide-slate-200 text-sm" aria-label="How your score is made up">
      {#each trust.factors as factor (factor.code)}
        <li class="flex items-center justify-between py-2">
          <span>{factorLabel(factor.code)} ({factor.count})</span>
          <span class="font-medium tabular-nums {factor.points < 0 ? 'text-red-700' : 'text-slate-900'}">
            {signedPoints(factor.points)}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>
