import { error } from '@sveltejs/kit';
import type { AthleteProfileApi } from './athlete-profile-api.ts';
import type { AthleteProfile } from './athlete-profile-api.ts';

export async function loadProfilePage(api: AthleteProfileApi, athleteId: string): Promise<AthleteProfile> {
  const result = await api.getProfile(athleteId);

  if (result.ok) {
    return result.value;
  }

  if (result.status === 404 || result.status === 400) {
    error(404, 'Not found');
  }

  error(502, 'Profile is unavailable right now');
}
