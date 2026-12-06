import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AthleteService } from '../athletes/athlete.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CURRENT_TOS_VERSION } from '../common/tos-version';

describe('AuthController', () => {
  let authService: DeepMockProxy<AuthService>;
  let controller: AuthController;

  beforeEach(() => {
    authService = mockDeep<AuthService>();
    authService.signup.mockResolvedValue({ status: 'verification_pending' });
    authService.verifyEmail.mockResolvedValue(undefined);
    authService.resendVerificationEmail.mockResolvedValue({ status: 'verification_pending' });
    controller = new AuthController(
      authService as unknown as AuthService,
      mockDeep<AthleteService>() as unknown as AthleteService,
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
});
