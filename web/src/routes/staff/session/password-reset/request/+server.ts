import type { RequestHandler } from './$types';
import { resolveClientIp } from '../../../../../lib/server/client-ip.ts';
import { staffSessionHandlers } from '../../../../../lib/server/staff-session-handlers.app.ts';

export const POST: RequestHandler = ({ request, getClientAddress }) =>
  staffSessionHandlers.requestPasswordReset(request, resolveClientIp(getClientAddress));
