import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { errorCode } from '../auth/error-code.ts';
import { REQUEST_FAILED } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import { downloadJson } from './download-json.ts';

export async function runExport(request: () => Promise<Response>, fallbackName: string): Promise<ApiResult<undefined>> {
  let response: Response;

  try {
    response = await request();
  } catch (error) {
    if (error instanceof NotAuthenticatedError) {
      return { ok: false, status: 401, code: 'not_authenticated' };
    }

    return REQUEST_FAILED;
  }

  if (!response.ok) {
    return { ok: false, status: response.status, code: await errorCode(response) };
  }

  try {
    await downloadJson(response, fallbackName);
  } catch {
    return REQUEST_FAILED;
  }

  return { ok: true, value: undefined };
}
