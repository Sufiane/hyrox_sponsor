<script lang="ts">
  import { ATHLETE_SEARCH_QUERY_MAX_LENGTH } from '@hyrox-sponsor/shared/athlete-search';
  import { INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_ON_DARK_CLASS } from '../ui/ui-classes.ts';

  interface Props {
    id?: string;
  }

  let { id = 'quick-search-q' }: Props = $props();
</script>

<form action="/athletes" method="GET" role="search" class="flex flex-col gap-1">
  <label for={id} class="{LABEL_CLASS} text-white!">Find an athlete to sponsor</label>
  <div class="flex gap-2">
    <input
      {id}
      type="search"
      name="q"
      class="{INPUT_CLASS} min-h-11 min-w-0 flex-1 text-base!"
      maxlength={ATHLETE_SEARCH_QUERY_MAX_LENGTH}
      autocomplete="off"
      placeholder="Search athletes by name"
    />
    <button type="submit" class="{PRIMARY_BUTTON_ON_DARK_CLASS} min-h-11 px-5">Search</button>
  </div>
</form>
