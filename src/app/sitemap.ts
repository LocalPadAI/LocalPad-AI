import type { MetadataRoute } from 'next';
import { FIXTURES } from '@/fixtures';
import { getConfig } from '@/server/config';

const PAGES = ['', '/discover', '/create', '/how-it-works', '/technology', '/proof', '/roadmap', '/terms', '/privacy'];

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getConfig().origin ?? 'http://localhost:3100';
  return [...PAGES, ...FIXTURES.map((f) => `/examples/${f.id}`)].map((path) => ({ url: `${origin}${path}` }));
}
