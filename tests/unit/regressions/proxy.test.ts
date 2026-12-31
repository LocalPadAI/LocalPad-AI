import { unstable_doesMiddlewareMatch as doesMatch } from 'next/experimental/testing/server';
import { expect, it } from 'vitest';
import nextConfig from '../../../next.config';
import { config } from '@/proxy';
const m = (url: string, headers = {}) => doesMatch({ config: config as never, nextConfig: {}, url, headers });
it('an ordinary page gets the policy', () => expect(m('/agent/x')).toBe(true));
it('a prefetched document gets it too, or a framing header from next.config', async () => {
  const rules = await nextConfig.headers!();
  const framing = rules.filter((r) => r.source === '/(.*)').flatMap((r) => r.headers).some((h) => /x-frame-options/i.test(h.key) || /frame-ancestors/.test(h.value));
  expect(m('/agent/x', { purpose: 'prefetch' }) || framing).toBe(true);
});
