import { getFixture } from '@/fixtures';
import { ApiError, json, route } from '@/server/http';

export const GET = route<{ id: string }>(async (_request, { id }) => {
  const fixture = getFixture(id);
  if (!fixture) throw new ApiError(404, 'not_found', 'There is no example with that name.');
  return json(fixture.manifest);
});
