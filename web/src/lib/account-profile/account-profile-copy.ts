export const COUNTRY_HEADING = 'Country';
export const COUNTRY_SELECT_LABEL = 'Your country';
export const COUNTRY_NOT_SET_LABEL = 'Not set';
export const COUNTRY_PUBLIC_LABEL = 'Show my country on my public profile and in athlete search';
export const COUNTRY_HELPER =
  'Optional. Off by default. When on, your country flag and code appear next to your name on your public profile and in search results, and sponsors can filter by it. Your name is still shown as first name and last initial.';
export const COUNTRY_SAVED = 'Saved. Changes can take up to a minute to show on public pages.';
export const COUNTRY_LOADING = 'Loading your country settings...';
export const COUNTRY_LOAD_FAILED = 'We could not load your country settings.';

const ERROR_MESSAGES: Record<string, string> = {
  country_invalid: 'That country is not valid. Pick one from the list.',
  country_required_for_public: 'Choose a country before showing it publicly.',
  not_authenticated: 'Your session has expired. Sign in again to save.',
};

const GENERIC_ERROR = 'We could not save your country settings. Try again.';

export function saveErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? GENERIC_ERROR;
}
