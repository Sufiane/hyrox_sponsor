import { render } from '@testing-library/svelte';
import Seo from './Seo.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('https://page.example/athletes?q=sam') } }));

function meta(selector: string): string | null {
  return document.head.querySelector(selector)?.getAttribute('content') ?? null;
}

describe('Seo', () => {
  describe('when rendered with defaults', () => {
    beforeEach(() => {
      render(Seo, { title: 'Find athletes | Hyrox Sponsor', description: 'Search athletes.', path: '/athletes?q=sam' });
    });

    it('sets the title and description', () => {
      expect(document.title).toBe('Find athletes | Hyrox Sponsor');
      expect(meta('meta[name="description"]')).toBe('Search athletes.');
    });

    it('points the canonical at the query-free absolute url', () => {
      expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
        'href',
        'https://page.example/athletes',
      );
      expect(meta('meta[property="og:url"]')).toBe('https://page.example/athletes');
    });

    it('omits the robots meta', () => {
      expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    });

    it('renders open graph and twitter tags with the default image', () => {
      expect(meta('meta[property="og:type"]')).toBe('website');
      expect(meta('meta[property="og:site_name"]')).toBe('Hyrox Sponsor');
      expect(meta('meta[property="og:image"]')).toBe('https://page.example/og-default.png');
      expect(meta('meta[property="og:image:width"]')).toBe('1200');
      expect(meta('meta[property="og:image:height"]')).toBe('630');
      expect(meta('meta[property="og:image:alt"]')).not.toBeNull();
      expect(meta('meta[name="twitter:card"]')).toBe('summary_large_image');
      expect(meta('meta[name="twitter:image"]')).toBe('https://page.example/og-default.png');
    });
  });

  describe('when noindex is set', () => {
    it('asks robots not to index or follow', () => {
      render(Seo, { title: 'Hidden', path: '/account', noindex: true });

      expect(meta('meta[name="robots"]')).toBe('noindex,nofollow');
    });
  });

  describe('when a custom image is given', () => {
    it('uses it and drops the default image dimensions', () => {
      render(Seo, { title: 'Card', path: '/x', image: 'https://cdn.example/a.png' });

      expect(meta('meta[property="og:image"]')).toBe('https://cdn.example/a.png');
      expect(meta('meta[property="og:image:width"]')).toBeNull();
    });
  });

  describe('when the description is very long', () => {
    it('truncates it', () => {
      render(Seo, { title: 'Long', path: '/x', description: 'word '.repeat(100) });

      expect(meta('meta[name="description"]')?.length).toBeLessThanOrEqual(155);
    });
  });
});
