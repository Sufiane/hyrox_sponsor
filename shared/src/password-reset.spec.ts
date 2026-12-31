import { PASSWORD_RESET_REQUESTED_STATUS, PASSWORD_RESET_TOKEN_INVALID } from './password-reset.ts';

describe('password reset contract', () => {
  it('keeps the wire status stable', () => {
    expect(PASSWORD_RESET_REQUESTED_STATUS).toBe('password_reset_requested');
  });

  it('keeps the invalid-token error code stable', () => {
    expect(PASSWORD_RESET_TOKEN_INVALID).toBe('password_reset_token_invalid');
  });
});
