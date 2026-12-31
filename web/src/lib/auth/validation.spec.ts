import { validateForgotPassword, validateLogin, validateResetPassword, validateSignup } from './validation.ts';

const VALID_SIGNUP = {
  name: 'Ada',
  email: 'ada@example.com',
  password: 'longenough1',
  confirmPassword: 'longenough1',
  adultAttested: true,
  tosAccepted: true,
};

describe('validateSignup', () => {
  describe('when everything is valid', () => {
    it('returns no errors', () => {
      expect(validateSignup(VALID_SIGNUP)).toEqual({});
    });
  });

  describe('name', () => {
    it.each(['', '   ', 'a'.repeat(101)])('rejects %j', (name) => {
      expect(validateSignup({ ...VALID_SIGNUP, name })).toHaveProperty('name');
    });

    it('accepts 100 characters', () => {
      expect(validateSignup({ ...VALID_SIGNUP, name: 'a'.repeat(100) })).not.toHaveProperty('name');
    });
  });

  describe('email', () => {
    it('rejects a malformed address', () => {
      expect(validateSignup({ ...VALID_SIGNUP, email: 'a' })).toHaveProperty('email');
    });
  });

  describe('password length', () => {
    it('rejects 9 characters', () => {
      const password = 'a'.repeat(9);

      expect(validateSignup({ ...VALID_SIGNUP, password, confirmPassword: password })).toHaveProperty('password');
    });

    it('accepts 10 characters', () => {
      const password = 'a'.repeat(10);

      expect(validateSignup({ ...VALID_SIGNUP, password, confirmPassword: password })).not.toHaveProperty('password');
    });

    it('rejects 129 characters', () => {
      const password = 'a'.repeat(129);

      expect(validateSignup({ ...VALID_SIGNUP, password, confirmPassword: password })).toHaveProperty('password');
    });
  });

  describe('confirm password', () => {
    describe('when it differs', () => {
      it('reports a mismatch', () => {
        expect(validateSignup({ ...VALID_SIGNUP, confirmPassword: 'different1' })).toEqual({
          confirmPassword: 'Passwords do not match.',
        });
      });
    });

    describe('when it is empty', () => {
      it('reports a mismatch', () => {
        expect(validateSignup({ ...VALID_SIGNUP, confirmPassword: '' })).toHaveProperty(
          'confirmPassword',
          'Passwords do not match.',
        );
      });
    });
  });

  describe('adult attestation', () => {
    it('is required', () => {
      expect(validateSignup({ ...VALID_SIGNUP, adultAttested: false })).toHaveProperty('adultAttested');
    });
  });

  describe('ToS acceptance', () => {
    describe('when unchecked', () => {
      it('reports the agreement message', () => {
        expect(validateSignup({ ...VALID_SIGNUP, tosAccepted: false })).toHaveProperty(
          'tosAccepted',
          'You must agree to the Terms of Service.',
        );
      });
    });

    describe('when checked', () => {
      it('has no tosAccepted error', () => {
        expect(validateSignup(VALID_SIGNUP)).not.toHaveProperty('tosAccepted');
      });
    });
  });
});

describe('validateForgotPassword', () => {
  describe('when the email is valid', () => {
    it('returns no errors', () => {
      expect(validateForgotPassword({ email: 'a@b.co' })).toEqual({});
    });
  });

  describe.each(['', 'nope'])('when the email is %j', (email) => {
    it('flags the email', () => {
      expect(validateForgotPassword({ email })).toEqual({ email: 'Enter a valid email address.' });
    });
  });
});

describe('validateResetPassword', () => {
  describe('when both fields match and are long enough', () => {
    it('returns no errors', () => {
      expect(validateResetPassword({ password: 'long-enough-1', confirmPassword: 'long-enough-1' })).toEqual({});
    });
  });

  describe('when the password is too short', () => {
    it('flags the password', () => {
      expect(validateResetPassword({ password: 'short', confirmPassword: 'short' })).toEqual({
        password: 'Password must be at least 10 characters.',
      });
    });
  });

  describe('when the password is too long', () => {
    it('flags the password', () => {
      const long = 'a'.repeat(129);

      expect(validateResetPassword({ password: long, confirmPassword: long })).toEqual({
        password: 'Password must be 128 characters or fewer.',
      });
    });
  });

  describe('when the confirmation differs', () => {
    it('flags the confirmation', () => {
      expect(validateResetPassword({ password: 'long-enough-1', confirmPassword: 'long-enough-2' })).toEqual({
        confirmPassword: 'Passwords do not match.',
      });
    });
  });
});

describe('validateLogin', () => {
  describe('when both fields are filled', () => {
    it('returns no errors', () => {
      expect(validateLogin({ email: 'a@b.co', password: 'x' })).toEqual({});
    });
  });

  describe('when fields are empty', () => {
    it('flags email and password', () => {
      expect(Object.keys(validateLogin({ email: '', password: '' }))).toEqual(['email', 'password']);
    });
  });
});
