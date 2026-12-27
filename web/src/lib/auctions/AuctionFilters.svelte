<script lang="ts">
  import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { PublicAuctionStatusFilter } from '@hyrox-sponsor/shared/public-auction';
  import { FOCUS_RING_CLASS, INPUT_CLASS, LABEL_CLASS, LINK_CLASS, SECONDARY_BUTTON_CLASS } from '../ui/ui-classes.ts';
  import { auctionListHref } from './auction-list-url.ts';
  import type { AuctionListParams } from './public-auction-api.ts';

  interface Props {
    params: AuctionListParams;
  }

  interface StatusOption {
    label: string;
    status: PublicAuctionStatusFilter | undefined;
  }

  const STATUS_OPTIONS: StatusOption[] = [
    { label: 'Open and upcoming', status: undefined },
    { label: 'Open', status: 'open' },
    { label: 'Upcoming', status: 'scheduled' },
    { label: 'Closed', status: 'closed' },
  ];
  const CHIP_CLASS = `inline-flex min-h-11 items-center rounded-full border border-line-strong px-4 text-sm font-medium aria-[current=true]:border-pitch aria-[current=true]:bg-pitch aria-[current=true]:font-bold aria-[current=true]:text-volt ${FOCUS_RING_CLASS}`;

  let { params }: Props = $props();

  const scoped = $derived(params.raceId != null || params.athleteId != null);
</script>

<div class="flex flex-col gap-3">
  <nav aria-label="Auction status" class="flex flex-wrap gap-2">
    {#each STATUS_OPTIONS as option (option.label)}
      <a
        class={CHIP_CLASS}
        href={auctionListHref({ ...params, status: option.status, cursor: undefined })}
        aria-current={params.status === option.status ? 'true' : undefined}
      >
        {option.label}
      </a>
    {/each}
  </nav>

  <form method="get" action="/auctions" class="flex flex-wrap items-end gap-3">
    {#if params.raceId != null}
      <input type="hidden" name="raceId" value={params.raceId} />
    {/if}
    {#if params.athleteId != null}
      <input type="hidden" name="athleteId" value={params.athleteId} />
    {/if}
    {#if params.status != null}
      <input type="hidden" name="status" value={params.status} />
    {/if}
    <label class="flex flex-col gap-1">
      <span class={LABEL_CLASS}>Body zone</span>
      <select class="{INPUT_CLASS} min-h-11 text-base" name="zone" value={params.zone ?? ''}>
        <option value="">All zones</option>
        {#each BODY_ZONES as zone (zone)}
          <option value={zone} selected={params.zone === zone}>{BODY_ZONE_LABELS[zone]}</option>
        {/each}
      </select>
    </label>
    <button class="{SECONDARY_BUTTON_CLASS} min-h-11" type="submit">Apply</button>
    {#if scoped}
      <a
        class="{LINK_CLASS} inline-flex min-h-11 items-center text-sm"
        href={auctionListHref({ status: params.status })}
      >
        Clear race and athlete filter
      </a>
    {/if}
  </form>
</div>
