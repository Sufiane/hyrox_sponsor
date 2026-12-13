export type RecoveryRequestResponse = { status: 'recovery_pending' };

export function toRecoveryRequestResponse(): RecoveryRequestResponse {
  return { status: 'recovery_pending' };
}
