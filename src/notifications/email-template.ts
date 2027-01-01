export type EmailContent = {
  preheader?: string;
  heading: string;
  paragraphs: string[];
  facts?: Array<{ label: string; value: string }>;
  cta?: { label: string; url: string };
  reference?: string;
  preferencesUrl?: string;
};

const BRAND = { name: 'HYROX Sponsor', accent: '#f5c400', ink: '#111111', muted: '#6b6b70', background: '#f4f4f5' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function assertHttpUrl(url: string): void {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new Error('email_link_invalid');
  }

  const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';

  if (!isHttp || parsed.username !== '' || parsed.password !== '') {
    throw new Error('email_link_invalid');
  }
}

function renderText(content: EmailContent): string {
  const blocks = [...content.paragraphs];

  if (content.facts != null && content.facts.length > 0) {
    blocks.push(content.facts.map((fact) => `${fact.label}: ${fact.value}`).join('\n'));
  }

  if (content.cta != null) {
    blocks.push(`${content.cta.label}: ${content.cta.url}`);
  }

  if (content.reference != null) {
    blocks.push(`Reference: ${content.reference}`);
  }

  if (content.preferencesUrl != null) {
    blocks.push(`Manage email preferences: ${content.preferencesUrl}`);
  }

  return blocks.join('\n\n');
}

function renderFacts(facts: Array<{ label: string; value: string }>): string {
  const rows = facts
    .map(
      (fact) =>
        `<tr><td style="padding:6px 16px 6px 0;color:${BRAND.muted};font-size:14px;">${escapeHtml(fact.label)}</td>` +
        `<td style="padding:6px 0;color:${BRAND.ink};font-size:14px;font-weight:600;">${escapeHtml(fact.value)}</td></tr>`,
    )
    .join('');

  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${rows}</table>`;
}

function renderButton(cta: { label: string; url: string }): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;"><tr>` +
    `<td style="background:${BRAND.accent};border-radius:6px;">` +
    `<a href="${escapeHtml(cta.url)}" style="display:inline-block;padding:12px 24px;color:${BRAND.ink};font-size:16px;font-weight:700;text-decoration:none;">${escapeHtml(cta.label)}</a>` +
    `</td></tr></table>`
  );
}

function renderFooterRow(content: EmailContent): string {
  const lines: string[] = [];

  if (content.reference != null) {
    lines.push(`Reference: ${escapeHtml(content.reference)}`);
  }

  if (content.preferencesUrl != null) {
    lines.push(
      `<a href="${escapeHtml(content.preferencesUrl)}" style="color:${BRAND.muted};">Manage email preferences</a>`,
    );
  }

  if (lines.length === 0) {
    return '';
  }

  return `<tr><td style="padding:16px 32px 24px;color:${BRAND.muted};font-size:12px;line-height:1.5;">${lines.join('<br>')}</td></tr>`;
}

function renderBody(content: EmailContent): string {
  const paragraphs = content.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px;color:${BRAND.ink};font-size:16px;line-height:1.5;">${escapeHtml(paragraph)}</p>`,
    )
    .join('');
  const facts = content.facts != null && content.facts.length > 0 ? renderFacts(content.facts) : '';
  const button = content.cta != null ? renderButton(content.cta) : '';

  return (
    `<h1 style="margin:0 0 16px;color:${BRAND.ink};font-size:22px;line-height:1.3;">${escapeHtml(content.heading)}</h1>` +
    paragraphs +
    facts +
    button
  );
}

function renderHtml(content: EmailContent): string {
  const preheader =
    content.preheader != null
      ? `<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.preheader)}</span>`
      : '';

  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="margin:0;padding:0;background:${BRAND.background};font-family:${FONT};">${preheader}` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.background};"><tr><td align="center" style="padding:24px 12px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:8px;">` +
    `<tr><td style="padding:20px 32px;background:${BRAND.ink};border-radius:8px 8px 0 0;color:${BRAND.accent};font-size:18px;font-weight:800;letter-spacing:1px;">${escapeHtml(BRAND.name)}</td></tr>` +
    `<tr><td style="padding:32px;">${renderBody(content)}</td></tr>` +
    renderFooterRow(content) +
    `</table></td></tr></table></body></html>`
  );
}

export function renderEmail(content: EmailContent): { html: string; text: string } {
  if (content.cta != null) {
    assertHttpUrl(content.cta.url);
  }

  if (content.preferencesUrl != null) {
    assertHttpUrl(content.preferencesUrl);
  }

  return { html: renderHtml(content), text: renderText(content) };
}
