<script lang="ts">
  import { countryFlag } from '@hyrox-sponsor/shared/country';
  import { countryName } from '../account-profile/country-options.ts';

  interface Props {
    country: string | null;
  }

  let { country }: Props = $props();
</script>

{#if country != null}
  <span class="inline-flex items-center gap-1 whitespace-nowrap" title={countryName(country)}>
    <span aria-hidden="true">{countryFlag(country)}</span>
    <span class="font-semibold tracking-wide">{country}</span>
  </span>
{/if}
