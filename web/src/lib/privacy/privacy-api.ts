export interface PrivacyApi {
  exportData(): Promise<Response>;
}

export function createPrivacyApi(baseUrl: string, authedFetch: typeof fetch): PrivacyApi {
  return {
    exportData(): Promise<Response> {
      return authedFetch(`${baseUrl}/athletes/me/export`, { method: 'GET' });
    },
  };
}
