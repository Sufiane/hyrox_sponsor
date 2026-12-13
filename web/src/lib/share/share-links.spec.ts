import { profileShareText, profileShareUrl, whatsappUrl, xIntentUrl } from './share-links.ts';

describe('profileShareUrl', () => {
  it('joins origin and athlete path', () => {
    expect(profileShareUrl('https://example.com', 'ath_1')).toBe('https://example.com/athletes/ath_1');
  });

  describe('when the origin has a trailing slash', () => {
    it('returns the same url', () => {
      expect(profileShareUrl('https://example.com/', 'ath_1')).toBe('https://example.com/athletes/ath_1');
    });
  });

  describe('when the id contains a slash or space', () => {
    it('encodes them', () => {
      expect(profileShareUrl('https://example.com', 'a/b c')).toBe('https://example.com/athletes/a%2Fb%20c');
    });
  });
});

describe('profileShareText', () => {
  it('names the athlete in the placeholder copy', () => {
    expect(profileShareText('Sam K.')).toBe(
      "Sponsor Sam K.'s Hyrox race on Hyrox Sponsor. See their verified results and trust score.",
    );
  });
});

describe('xIntentUrl', () => {
  it('targets the x.com post intent', () => {
    expect(xIntentUrl('hi', 'https://example.com/a').startsWith('https://x.com/intent/post?')).toBe(true);
  });

  describe('when the text has reserved characters and emoji', () => {
    it('round-trips text and url through the query', () => {
      const text = 'Tom & Jerry #1 \u{1F3CB}';
      const url = 'https://example.com/a?b=1&c=2';
      const parsed = new URL(xIntentUrl(text, url));

      expect(parsed.searchParams.get('text')).toBe(text);
      expect(parsed.searchParams.get('url')).toBe(url);
    });
  });
});

describe('whatsappUrl', () => {
  it('targets wa.me with a text param', () => {
    expect(whatsappUrl('hi', 'https://example.com/a').startsWith('https://wa.me/?text=')).toBe(true);
  });

  describe('when the text has reserved characters', () => {
    it('carries text and url joined by a space', () => {
      const text = 'Tom & Jerry #1';
      const url = 'https://example.com/a?b=1&c=2';
      const parsed = new URL(whatsappUrl(text, url));

      expect(parsed.searchParams.get('text')).toBe(`${text} ${url}`);
    });
  });
});
