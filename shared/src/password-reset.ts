export const PASSWORD_RESET_REQUESTED_STATUS = 'password_reset_requested';
export const PASSWORD_RESET_TOKEN_INVALID = 'password_reset_token_invalid';

export type PasswordResetRequestedResult = { status: typeof PASSWORD_RESET_REQUESTED_STATUS };
export type PasswordResetRequestInput = { email: string };
export type PasswordResetConfirmInput = { token: string; newPassword: string };
