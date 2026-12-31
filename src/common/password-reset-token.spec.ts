import { createPasswordResetToken, hashPasswordResetToken } from './password-reset-token';

describe('createPasswordResetToken', () => {
  it('returns a url-safe token whose hash is its sha256', () => {
    const created = createPasswordResetToken();

    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.hash).toBe(hashPasswordResetToken(created.token));
  });

  it('returns a different token each time', () => {
    expect(createPasswordResetToken().token).not.toBe(createPasswordResetToken().token);
  });
});
