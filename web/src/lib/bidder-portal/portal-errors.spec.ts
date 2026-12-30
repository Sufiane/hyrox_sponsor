import { portalErrorMessage } from './portal-errors.ts';

describe('portalErrorMessage', () => {
  it('explains throttling', () => {
    expect(portalErrorMessage('request_failed', 429)).toBe('Too many requests. Wait a minute and try again.');
  });

  it('maps a known code', () => {
    expect(portalErrorMessage('request_failed')).toContain('could not reach the server');
  });

  it('falls back for unknown codes', () => {
    expect(portalErrorMessage('weird')).toBe('Something went wrong. Try again.');
  });
});
