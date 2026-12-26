import { publicResultsApi } from '../lib/results/public-results-api.server.ts';
import { loadHomeRaces } from '../lib/results/home-races-loader.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ fetch }) => loadHomeRaces(publicResultsApi(fetch), Date.now());
