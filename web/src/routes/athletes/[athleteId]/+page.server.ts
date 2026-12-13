import { publicAthleteProfileApi } from '../../../lib/athletes/athlete-profile-api.server.ts';
import { loadProfilePage } from '../../../lib/athletes/profile-loader.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ fetch, params }) =>
  loadProfilePage(publicAthleteProfileApi(fetch), params.athleteId);
