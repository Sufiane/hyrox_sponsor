<script lang="ts">
  import { page } from '$app/state';
  import {
    DEFAULT_DESCRIPTION,
    DEFAULT_OG_IMAGE_ALT,
    DEFAULT_OG_IMAGE_PATH,
    OG_IMAGE_HEIGHT,
    OG_IMAGE_WIDTH,
    SITE_NAME,
    absoluteUrl,
    canonicalPath,
    resolveSiteOrigin,
    truncateDescription,
  } from './seo.ts';

  interface Props {
    title: string;
    description?: string;
    path: string;
    image?: string;
    noindex?: boolean;
    type?: string;
  }

  let { title, description = DEFAULT_DESCRIPTION, path, image, noindex = false, type = 'website' }: Props = $props();

  const origin = $derived(resolveSiteOrigin(import.meta.env.VITE_SITE_URL, page.url.origin));
  const canonical = $derived(absoluteUrl(origin, canonicalPath(path)));
  const summary = $derived(truncateDescription(description));
  const imageUrl = $derived(image ?? absoluteUrl(origin, DEFAULT_OG_IMAGE_PATH));
  const isDefaultImage = $derived(image == null);
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={summary} />
  <link rel="canonical" href={canonical} />
  {#if noindex}
    <meta name="robots" content="noindex,nofollow" />
  {/if}
  <meta property="og:title" content={title} />
  <meta property="og:description" content={summary} />
  <meta property="og:url" content={canonical} />
  <meta property="og:type" content={type} />
  <meta property="og:site_name" content={SITE_NAME} />
  <meta property="og:image" content={imageUrl} />
  {#if isDefaultImage}
    <meta property="og:image:alt" content={DEFAULT_OG_IMAGE_ALT} />
    <meta property="og:image:width" content={String(OG_IMAGE_WIDTH)} />
    <meta property="og:image:height" content={String(OG_IMAGE_HEIGHT)} />
  {/if}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={summary} />
  <meta name="twitter:image" content={imageUrl} />
</svelte:head>
