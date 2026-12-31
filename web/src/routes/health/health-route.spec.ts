import { describe, expect, it } from 'vitest';
import { GET } from './+server.ts';

describe('GET /health', () => {
  it('returns ok without touching the API', async () => {
    const response = await GET({} as Parameters<typeof GET>[0]);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
