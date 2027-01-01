import { createPrivacyApi } from './privacy-api.ts';

describe('createPrivacyApi', () => {
  it('requests the athlete export through the authed fetch', async () => {
    const authedFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));

    const response = await createPrivacyApi('http://api.test', authedFetch).exportData();

    expect(authedFetch).toHaveBeenCalledWith('http://api.test/athletes/me/export', { method: 'GET' });
    expect(response.ok).toBe(true);
  });
});
