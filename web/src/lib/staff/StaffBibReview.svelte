<script lang="ts">
  import type { ApiResult } from '../results/api-result.ts';
  import { divisionLabel } from '../results/division-label.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import StaffDecisionBar from './kit/StaffDecisionBar.svelte';
  import StaffSignedImage from './kit/StaffSignedImage.svelte';
  import StaffStat from './kit/StaffStat.svelte';
  import { STAFF_PANEL_CLASS } from '../ui/ui-classes.ts';
  import { authedStaffBibApi } from './authed-staff-bib-api.ts';
  import { STAFF_BIB_STALE_CODES, staffBibErrorMessage } from './staff-bib-errors.ts';
  import type { StaffBibApi } from './staff-bib-api.ts';
  import type { StaffBibItem } from './staff-bib-types.ts';

  interface Props {
    item: StaffBibItem;
    api?: StaffBibApi;
    onReviewed: (outcome: 'approved' | 'rejected') => void;
    onStale: (code: string) => void;
  }

  let { item, api = authedStaffBibApi(), onReviewed, onStale }: Props = $props();

  async function loadDocument(): Promise<ApiResult<{ url: string; expiresAt: string }>> {
    return api.getDocumentUrl(item.raceEntryId);
  }
</script>

<div class="flex max-w-3xl flex-col gap-4">
  <header class="flex flex-col gap-1">
    <h2 class="text-lg font-semibold">{item.athleteName}</h2>
    <p class="text-sm text-ink-soft">{item.raceName}, {formatRaceDate(item.raceDate, 'UTC')}</p>
  </header>

  <dl role="group" aria-label="Bib summary" class={`${STAFF_PANEL_CLASS} grid grid-cols-2 gap-3 sm:grid-cols-3`}>
    <StaffStat label="Bib number" value={item.bibNumber ?? 'None'} />
    <StaffStat label="Division" value={divisionLabel(item.division)} />
    <StaffStat label="Submitted" value={formatRaceDate(item.submittedAt, 'UTC')} />
  </dl>

  {#key item.documentKey}
    <StaffSignedImage load={loadDocument} alt={`Bib document for ${item.athleteName}`} />
  {/key}

  <StaffDecisionBar
    resetKey={`${item.raceEntryId}:${item.documentKey}`}
    noun="bib"
    approve={() => api.approve(item.raceEntryId, item.documentKey)}
    reject={(reason) => api.reject(item.raceEntryId, item.documentKey, reason)}
    staleCodes={STAFF_BIB_STALE_CODES}
    errorMessage={staffBibErrorMessage}
    {onReviewed}
    {onStale}
  />
</div>
