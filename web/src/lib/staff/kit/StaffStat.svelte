<script lang="ts">
  import { STAFF_STAT_LABEL_CLASS, STAFF_STAT_VALUE_CLASS } from '../../ui/ui-classes.ts';

  interface Props {
    label: string;
    value: string;
  }

  let { label, value }: Props = $props();
</script>

<div class="flex flex-col">
  <dt class={STAFF_STAT_LABEL_CLASS}>{label}</dt>
  <dd class={STAFF_STAT_VALUE_CLASS}>{value}</dd>
</div>
