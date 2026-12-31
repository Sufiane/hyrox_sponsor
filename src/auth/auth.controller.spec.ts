import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AthleteService } from '../athletes/athlete.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordResetService } from './password-reset.service';
import { CURRENT_TOS_VERSION } from '../common/tos-version';

describe('AuthController', () => {
  let authService: DeepMockProxy<AuthService>;
  let passwordResetService: DeepMockProxy<PasswordResetService>;
  let controller: AuthController;

  beforeEach(() => {
    authService = mockDeep<AuthService>();
    passwordResetService = mockDeep<PasswordResetService>();
    passwordResetService.requestReset.mockResolvedValue({ status: 'password_reset_requested' });
    passwordResetService.confirmReset.mockResolvedValue(undefined);
    authService.signup.mockResolvedValue({ status: 'verification_pending' });
    authService.verifyEmail.mockResolvedValue(undefined);
    authService.resendVerificationEmail.mockResolvedValue({ status: 'verification_pending' });
    controller = new AuthController(
      authService as unknown as AuthService,
      mockDeep<AthleteService>() as unknown as AthleteService,
      passwordResetService as unknown as PasswordResetService,
    );
  });

  describe('signup', () => {
    it('returns verification_pending', async () => {
      const result = await controller.signup({
        name: 'Jamie Lee',
        email: 'jamie@example.com',
        password: 'plaintext-password-123',
        adultAttested: true,
        tosVersion: CURRENT_TOS_VERSION,
      });

      expect(result).toEqual({ status: 'verification_pending' });
      expect(authService.signup).toHaveBeenCalled();
    });
  });

  describe('verifyEmail', () => {
    it('verifies the dto token', async () => {
      await controller.verifyEmail({ token: 'raw-token' });

      expect(authService.verifyEmail).toHaveBeenCalledWith('raw-token');
    });
  });

  describe('resendVerification', () => {
    it('returns verification_pending', async () => {
      const result = await controller.resendVerification({ email: 'jamie@example.com' });

      expect(result).toEqual({ status: 'verification_pending' });
      expect(authService.resendVerificationEmail).toHaveBeenCalledWith('jamie@example.com');
    });
  });

  describe('requestPasswordReset', () => {
    it('returns the service result for the dto email', async () => {
      const result = await controller.requestPasswordReset({ email: 'jamie@example.com' });

      expect(result).toEqual({ status: 'password_reset_requested' });
      expect(passwordResetService.requestReset).toHaveBeenCalledWith('jamie@example.com');
    });

    it('is throttled to 3 per minute', () => {
      const handler = AuthController.prototype.requestPasswordReset;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(3);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });

  describe('confirmPasswordReset', () => {
    it('delegates the token and new password and resolves undefined', async () => {
      const result = await controller.confirmPasswordReset({ token: 'raw-token', newPassword: 'a-new-password' });

      expect(result).toBeUndefined();
      expect(passwordResetService.confirmReset).toHaveBeenCalledWith('raw-token', 'a-new-password');
    });

    it('is throttled to 10 per minute', () => {
      const handler = AuthController.prototype.confirmPasswordReset;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(10);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });
});
