export interface SessionStaff {
  id: string;
  name: string;
  email: string;
}

export interface StaffAccessGrant {
  accessToken: string;
  expiresIn: number;
}

export interface StaffAuthGrant extends StaffAccessGrant {
  staff: SessionStaff;
}

export class StaffApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'StaffApiError';
  }
}
