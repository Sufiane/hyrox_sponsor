import { absoluteUrl, canonicalPath, resolveSiteOrigin, truncateDescription } from './seo.ts';

describe('resolveSiteOrigin', () => {
  describe('when a site url is configured', () => {
    it('uses it without a trailing slash', () => {
      expect(resolveSiteOrigin('https://hyrox.example/', 'http://localhost:5173')).toBe('https://hyrox.example');
    });
  });

  describe('when the site url has a path', () => {
    it('keeps only the origin', () => {
      expect(resolveSiteOrigin('https://hyrox.example/app/', 'http://localhost:5173')).toBe('https://hyrox.example');
    });
  });

  describe('when the site url is blank, missing or invalid', () => {
    it.each([undefined, '', '  ', 'hyrox.example', 'javascript:alert(1)', 'not a url'])(
      'falls back to the page origin for %j',
      (configured) => {
        expect(resolveSiteOrigin(configured, 'http://localhost:5173')).toBe('http://localhost:5173');
      },
    );
  });
});

describe('absoluteUrl', () => {
  it('joins origin and path', () => {
    expect(absoluteUrl('https://hyrox.example', '/athletes')).toBe('https://hyrox.example/athletes');
  });

  describe('when the path has no leading slash', () => {
    it('adds one', () => {
      expect(absoluteUrl('https://hyrox.example', 'athletes')).toBe('https://hyrox.example/athletes');
    });
  });
});

describe('canonicalPath', () => {
  it.each([
    ['/results/r1?division=X&page=2', '/results/r1'],
    ['/results/r1#top', '/results/r1'],
    ['/results', '/results'],
  ])('reduces %s to %s', (input, expected) => {
    expect(canonicalPath(input)).toBe(expected);
  });
});

describe('truncateDescription', () => {
  describe('when the text fits', () => {
    it('returns it with whitespace collapsed', () => {
      expect(truncateDescription('  a   short\ntext ')).toBe('a short text');
    });
  });

  describe('when the text is too long', () => {
    const result = truncateDescription('word '.repeat(60));

    it('stays within the limit', () => {
      expect(result.length).toBeLessThanOrEqual(155);
    });

    it('ends with an ellipsis on a word boundary', () => {
      expect(result.endsWith('word\u2026')).toBe(true);
    });
  });
});
