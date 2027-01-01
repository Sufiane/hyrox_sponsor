import { privacyErrorMessage } from './privacy-errors.ts';

describe('privacyErrorMessage', () => {
  describe('when the server returns 429', () => {
    it('asks to try again in a minute', () => {
      expect(privacyErrorMessage('too_many_requests', 429)).toBe('Try again in a minute.');
    });
  });

  describe('when the request never reached the server', () => {
    it('mentions the connection', () => {
      expect(privacyErrorMessage('request_failed', 502)).toContain('connection');
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to a generic message', () => {
      expect(privacyErrorMessage('weird', 500)).toBe('We could not prepare your export. Try again.');
    });
  });
});
