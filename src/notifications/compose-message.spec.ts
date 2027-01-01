import { normalizeEmail } from '../common/email';
import { composeMessage } from './compose-message';
import { renderEmail, type EmailContent } from './email-template';

describe('composeMessage', () => {
  const content: EmailContent = { heading: 'Outbid', paragraphs: ['You were outbid.'], reference: 'auction-1' };

  it('keeps kind, recipient, subject and idempotency key', () => {
    const to = normalizeEmail('Jane@example.com');
    const message = composeMessage({
      kind: 'athlete_banned',
      to,
      subject: 'Subject',
      idempotencyKey: 'key-1',
      content,
    });

    expect(message).toMatchObject({ kind: 'athlete_banned', to, subject: 'Subject', idempotencyKey: 'key-1' });
  });

  it('fills text and html from the renderer', () => {
    const message = composeMessage({
      kind: 'athlete_banned',
      to: normalizeEmail('jane@example.com'),
      subject: 'Subject',
      idempotencyKey: 'key-1',
      content,
    });

    expect(message.text).toBe(renderEmail(content).text);
    expect(message.html).toBe(renderEmail(content).html);
  });
});
