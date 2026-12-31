import { publicConfig } from '@/server/config';
import { json, route } from '@/server/http';

export const GET = route(async () => json(publicConfig()));
