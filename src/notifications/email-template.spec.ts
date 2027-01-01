import { renderEmail } from './email-template';

const base = { heading: 'Outbid', paragraphs: ['First.', 'Second.'] };

describe('renderEmail', () => {
  describe('when only paragraphs and a reference are given', () => {
    it('renders text identical to the legacy format', () => {
      const { text } = renderEmail({ ...base, reference: 'auction-1' });

      expect(text).toBe('First.\n\nSecond.\n\nReference: auction-1');
    });
  });

  describe('when a cta is given', () => {
    it('adds the button to html and label plus url to text', () => {
      const { html, text } = renderEmail({
        ...base,
        cta: { label: 'View auction', url: 'https://app.test/auctions/1' },
      });

      expect(html).toContain('href="https://app.test/auctions/1"');
      expect(text).toContain('View auction: https://app.test/auctions/1');
    });
  });

  describe('when the cta url is not http or https', () => {
    it.each(['javascript:alert(1)', 'data:text/html,x', 'ftp://app.test/x', '//app.test/x', 'not a url'])(
      'throws email_link_invalid for %s',
      (url) => {
        expect(() => renderEmail({ ...base, cta: { label: 'x', url } })).toThrow('email_link_invalid');
      },
    );
  });

  describe('when the cta url embeds credentials', () => {
    it('throws email_link_invalid', () => {
      expect(() => renderEmail({ ...base, cta: { label: 'x', url: 'https://user:pass@app.test/x' } })).toThrow(
        'email_link_invalid',
      );
    });
  });

  describe('when the preferences url is not http or https', () => {
    it('throws email_link_invalid', () => {
      expect(() => renderEmail({ ...base, preferencesUrl: 'javascript:alert(1)' })).toThrow('email_link_invalid');
    });
  });

  describe('when the cta url contains quotes', () => {
    it('escapes them inside the href attribute', () => {
      const { html } = renderEmail({
        ...base,
        cta: { label: 'Go', url: 'https://app.test/x?a="b"&c=d' },
      });

      expect(html).not.toContain('a="b"');
      expect(html).toContain('&quot;');
      expect(html).toContain('&amp;c=d');
    });
  });

  describe('when content contains html', () => {
    it('escapes it in html and leaves text untouched', () => {
      const { html, text } = renderEmail({ heading: 'H', paragraphs: ['<script>x</script> & co'] });

      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;x&lt;/script&gt; &amp; co');
      expect(text).toContain('<script>x</script> & co');
    });
    it.each([
      ['heading', { heading: '<b>h</b>', paragraphs: ['p'] }, '&lt;b&gt;h&lt;/b&gt;'],
      ['preheader', { ...base, preheader: '<i>pre</i>' }, '&lt;i&gt;pre&lt;/i&gt;'],
      ['fact label', { ...base, facts: [{ label: '<u>l</u>', value: 'v' }] }, '&lt;u&gt;l&lt;/u&gt;'],
      ['fact value', { ...base, facts: [{ label: 'l', value: '<s>v</s>' }] }, '&lt;s&gt;v&lt;/s&gt;'],
      ['cta label', { ...base, cta: { label: '<em>c</em>', url: 'https://app.test/' } }, '&lt;em&gt;c&lt;/em&gt;'],
      ['reference', { ...base, reference: '<r>' }, 'Reference: &lt;r&gt;'],
    ])('escapes the %s', (_field, content, escaped) => {
      const { html } = renderEmail(content);

      expect(html).toContain(escaped);
      expect(html).not.toMatch(/<(b|i|u|s|em|r)>/);
    });
  });

  describe('when neither reference nor preferencesUrl is given', () => {
    it('renders no footer row', () => {
      expect(renderEmail(base).html).not.toContain('font-size:12px');
    });
  });

  describe('when facts are given', () => {
    it('renders them as rows in html and Label: value lines in text', () => {
      const { html, text } = renderEmail({ ...base, facts: [{ label: 'Amount', value: '$9.41' }] });

      expect(html).toContain('Amount');
      expect(text).toContain('Amount: $9.41');
    });
  });

  describe('when preferencesUrl is given', () => {
    it('adds a manage preferences link to both parts', () => {
      const { html, text } = renderEmail({ ...base, preferencesUrl: 'https://app.test/account/notifications' });

      expect(html).toContain('href="https://app.test/account/notifications"');
      expect(text).toContain('Manage email preferences: https://app.test/account/notifications');
    });
  });

  describe('when preheader is given', () => {
    it('renders a hidden preheader span', () => {
      expect(renderEmail({ ...base, preheader: 'Preview' }).html).toContain('display:none');
    });
  });

  describe('when preheader is absent', () => {
    it('renders no hidden preheader span', () => {
      expect(renderEmail(base).html).not.toContain('display:none');
    });
  });

  describe('when rendering html', () => {
    it('is a full document with inline styles and the heading', () => {
      const { html } = renderEmail(base);

      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain('<h1');
      expect(html).toContain('Outbid');
      expect(html).not.toContain('<style');
    });
  });
});
