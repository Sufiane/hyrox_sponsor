import { UnauthorizedException } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { StaffId } from '../common/ids';
import { StaffAuthController } from './staff-auth.controller';
import { StaffPasswordResetService } from './staff-password-reset.service';
import { StaffAuthService, type StaffAuthTokens, type StaffLoginResult } from './staff-auth.service';
import type { StaffRow } from './staff.db';
import { StaffService } from './staff.service';

describe('StaffAuthController', () => {
  const id = 'staff-1' as StaffId;
  const tokens: StaffAuthTokens = { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 };
  let authService: DeepMockProxy<StaffAuthService>;
  let staffService: DeepMockProxy<StaffService>;
  let passwordResetService: DeepMockProxy<StaffPasswordResetService>;
  let controller: StaffAuthController;

  beforeEach(() => {
    authService = mockDeep<StaffAuthService>();
    staffService = mockDeep<StaffService>();
    passwordResetService = mockDeep<StaffPasswordResetService>();
    controller = new StaffAuthController(authService, staffService, passwordResetService);
  });

  describe('login', () => {
    it('delegates and returns the result', async () => {
      const result: StaffLoginResult = { ...tokens, staff: { id, name: 'Jane', email: 'jane@example.com' } };

      authService.login.mockResolvedValue(result);

      expect(await controller.login({ email: 'jane@example.com', password: 'secret-password' })).toBe(result);
      expect(authService.login).toHaveBeenCalledWith({ email: 'jane@example.com', password: 'secret-password' });
    });
  });

  describe('requestPasswordReset', () => {
    it('delegates the email and returns the neutral result', async () => {
      passwordResetService.requestReset.mockResolvedValue({ status: 'password_reset_requested' });

      const result = await controller.requestPasswordReset({ email: 'jane@example.com' });

      expect(result).toEqual({ status: 'password_reset_requested' });
      expect(passwordResetService.requestReset).toHaveBeenCalledWith('jane@example.com');
    });

    it('is throttled to 3 per minute', () => {
      const handler = StaffAuthController.prototype.requestPasswordReset;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(3);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });

  describe('confirmPasswordReset', () => {
    it('delegates the token and new password and resolves void', async () => {
      passwordResetService.confirmReset.mockResolvedValue(undefined);

      await expect(
        controller.confirmPasswordReset({ token: 'raw-token', newPassword: 'a-new-password' }),
      ).resolves.toBeUndefined();
      expect(passwordResetService.confirmReset).toHaveBeenCalledWith('raw-token', 'a-new-password');
    });

    it('is throttled to 5 per minute', () => {
      const handler = StaffAuthController.prototype.confirmPasswordReset;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(5);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });

  describe('refresh', () => {
    it('delegates with the refresh token', async () => {
      authService.refresh.mockResolvedValue(tokens);

      expect(await controller.refresh({ refreshToken: 'refresh' })).toBe(tokens);
      expect(authService.refresh).toHaveBeenCalledWith('refresh');
    });
  });

  describe('logout', () => {
    it('delegates and resolves void', async () => {
      authService.logout.mockResolvedValue(undefined);

      await expect(controller.logout({ refreshToken: 'refresh' })).resolves.toBeUndefined();
      expect(authService.logout).toHaveBeenCalledWith('refresh');
    });
  });

  describe('me', () => {
    describe('when the staff row exists', () => {
      it('returns the public shape', async () => {
        staffService.findActiveById.mockResolvedValue({
          id,
          name: 'Jane',
          email: 'jane@example.com',
          passwordHash: '$argon2id$x',
        } as StaffRow);

        expect(await controller.me(id)).toEqual({ id, name: 'Jane', email: 'jane@example.com' });
      });
    });

    describe('when the staff row has vanished', () => {
      it('throws invalid_token', async () => {
        staffService.findActiveById.mockResolvedValue(null);

        await expect(controller.me(id)).rejects.toThrow(UnauthorizedException);
        await expect(controller.me(id)).rejects.toThrow('invalid_token');
      });
    });
  });
});
