<script lang="ts">
  import type { ApiResult } from '../results/api-result.ts';
  import { divisionLabel } from '../results/division-label.ts';
  import { formatFinishTime } from '../results/format-finish-time.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import {
    BADGE_BASE_CLASS,
    BADGE_SUCCESS_CLASS,
    BADGE_WARN_CLASS,
    LINK_CLASS,
    STAFF_PANEL_CLASS,
  } from '../ui/ui-classes.ts';
  import StaffDecisionBar from './kit/StaffDecisionBar.svelte';
  import StaffSignedImage from './kit/StaffSignedImage.svelte';
  import StaffStat from './kit/StaffStat.svelte';
  import { authedStaffResultApi } from './authed-staff-result-api.ts';
  import { STAFF_RESULT_STALE_CODES, staffResultErrorMessage } from './staff-result-errors.ts';
  import type { StaffResultApi } from './staff-result-api.ts';
  import type { StaffResultDetail, StaffResultItem } from './staff-result-types.ts';

  interface Props {
    item: StaffResultItem;
    api?: StaffResultApi;
    onReviewed: (outcome: 'approved' | 'rejected') => void;
    onStale: (code: string) => void;
  }

  let { item, api = authedStaffResultApi(), onReviewed, onStale }: Props = $props();

  let detail = $state<StaffResultDetail | null>(null);

  let bibVerified = $derived(item.bibVerificationStatus === 'VERIFIED');
  let proofHref = $derived(detail?.proofUrl != null && /^https?:\/\//i.test(detail.proofUrl) ? detail.proofUrl : null);

  async function loadPhoto(): Promise<ApiResult<{ url: string; expiresAt: string }>> {
    const result = await api.getDetail(item.raceResultId);

    if (!result.ok) {
      return result;
    }

    detail = result.value;

    return { ok: true, value: { url: result.value.photoUrl, expiresAt: result.value.photoUrlExpiresAt } };
  }
</script>

<div class="flex max-w-3xl flex-col gap-4">
  <header class="flex flex-col gap-1">
    <h2 class="text-lg font-semibold">{item.athleteName}</h2>
    <p class="text-sm text-ink-soft">{item.raceName}, {formatRaceDate(item.raceDate, 'UTC')}</p>
  </header>

  <dl role="group" aria-label="Result summary" class={`${STAFF_PANEL_CLASS} grid grid-cols-2 gap-3 sm:grid-cols-3`}>
    <StaffStat label="Claimed finish time" value={formatFinishTime(item.finishTimeSeconds)} />
    <StaffStat label="Division" value={divisionLabel(item.division)} />
    <StaffStat label="Bib number" value={item.bibNumber ?? 'None'} />
  </dl>

  <p>
    {#if bibVerified}
      <span class={`${BADGE_BASE_CLASS} ${BADGE_SUCCESS_CLASS}`}>Bib verified</span>
    {:else}
      <span class={`${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS}`}>Bib not verified yet</span>
    {/if}
  </p>

  <StaffSignedImage load={loadPhoto} alt={`Finish photo for ${item.athleteName}`} />

  {#if detail != null}
    <p class="text-sm">
      {#if proofHref != null}
        <a href={proofHref} target="_blank" rel="noopener noreferrer" class={LINK_CLASS}>Open proof link</a>
      {:else if detail.proofUrl == null}
        <span class="text-ink-soft">No proof link provided.</span>
      {/if}
    </p>
  {/if}

  <StaffDecisionBar
    resetKey={`${item.raceResultId}:${item.submittedAt}`}
    noun="result"
    approve={() => api.approve(item.raceResultId, item.submittedAt)}
    reject={(reason) => api.reject(item.raceResultId, item.submittedAt, reason)}
    staleCodes={STAFF_RESULT_STALE_CODES}
    errorMessage={staffResultErrorMessage}
    {onReviewed}
    {onStale}
  />
</div>
