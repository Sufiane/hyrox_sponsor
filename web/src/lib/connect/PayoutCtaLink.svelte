<script lang="ts">
  import { PRIMARY_BUTTON_CLASS } from '../ui/ui-classes.ts';

  interface Props {
    label: string;
  }

  let { label }: Props = $props();
</script>

<a class="inline-block shrink-0 text-center no-underline {PRIMARY_BUTTON_CLASS}" href="/account/payouts">{label}</a>
