import { normalizeEmail } from '../common/email';
import { athleteId } from '../common/ids';
import { athleteBanMessage } from './athlete-ban-message';

const context = {
  athleteId: athleteId('athlete-1'),
  athleteName: 'Alex Runner',
  athleteEmail: normalizeEmail('alex@example.com'),
  activeCount: 3,
  bannedAt: new Date('2026-12-13T10:00:00.000Z'),
};

describe('athleteBanMessage', () => {
  it('uses the athlete_banned kind and addresses the athlete', () => {
    const message = athleteBanMessage(context);

    expect(message.kind).toBe('athlete_banned');
    expect(message.to).toBe('alex@example.com');
  });

  it('states the strike count and that appeals go to support', () => {
    const message = athleteBanMessage(context);

    expect(message.text).toContain('3 strikes');
    expect(message.text).toContain('Alex Runner');
    expect(message.text.toLowerCase()).toContain('contact support');
  });

  it('keys idempotency on the athlete and the ban epoch in milliseconds', () => {
    const message = athleteBanMessage(context);

    expect(message.idempotencyKey).toBe(`athlete-1:athlete_banned:${context.bannedAt.getTime()}`);
  });
});
