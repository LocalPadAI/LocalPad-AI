import { sessionCookie } from '@/server/auth';
import { json, requireSameOrigin, route } from '@/server/http';

export const POST = route(async (request) => {
  requireSameOrigin(request);
  return json({ session: null }, { headers: { 'set-cookie': sessionCookie(null) } });
});
