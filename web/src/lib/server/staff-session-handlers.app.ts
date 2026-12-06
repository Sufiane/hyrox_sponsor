import { dev } from '$app/env';
import { createBackendStaffAuth } from './backend-staff-auth.ts';
import { createStaffSessionHandlers } from './staff-session-handlers.ts';

export const staffSessionHandlers = createStaffSessionHandlers({
  backend: createBackendStaffAuth({
    baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    fetchImpl: fetch,
  }),
  secure: !dev,
  maxAgeSeconds: 2_592_000,
});
