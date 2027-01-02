export const SITE_NAME = 'Hyrox Sponsor';
export const DEFAULT_DESCRIPTION =
  'Sponsor a Hyrox athlete. Bid on a body-zone sponsorship auction, then see the proof and verified race results.';
export const DEFAULT_OG_IMAGE_PATH = '/og-default.png';
export const DEFAULT_OG_IMAGE_ALT = 'Hyrox Sponsor: sponsor athletes, one body zone at a time';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

const MAX_DESCRIPTION_LENGTH = 155;
const ELLIPSIS = '\u2026';

function configuredOrigin(configured: string | undefined): string | null {
  try {
    const parsed = new URL(configured?.trim() ?? '');

    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function resolveSiteOrigin(configured: string | undefined, pageOrigin: string): string {
  return configuredOrigin(configured) ?? pageOrigin.replace(/\/+$/, '');
}

export function absoluteUrl(origin: string, path: string): string {
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

export function canonicalPath(path: string): string {
  const end = path.search(/[?#]/);

  return end === -1 ? path : path.slice(0, end);
}

export function truncateDescription(text: string, max: number = MAX_DESCRIPTION_LENGTH): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();

  if (collapsed.length <= max) {
    return collapsed;
  }

  const cut = collapsed.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut;

  return `${base.replace(/[\s.,;:!-]+$/, '')}${ELLIPSIS}`;
}
