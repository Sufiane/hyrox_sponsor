import { staffAuthErrorMessage } from './staff-auth-errors.ts';

describe('staffAuthErrorMessage', () => {
  it.each([
    ['invalid_credentials', 'Email or password is incorrect.'],
    ['invalid_token', 'Your session has expired. Sign in again.'],
    ['invalid_refresh_token', 'Your session has expired. Sign in again.'],
    ['password_reset_token_invalid', 'This reset link is invalid or has expired. Request a new one.'],
    ['validation_failed', 'Check the highlighted fields and try again.'],
    ['something_else', 'Something went wrong. Try again.'],
  ])('maps %s', (code, message) => {
    expect(staffAuthErrorMessage(code)).toBe(message);
  });

  describe('when the status is 429', () => {
    it('asks to wait regardless of code', () => {
      expect(staffAuthErrorMessage('invalid_credentials', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });
  });
});
