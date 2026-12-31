import type { MetadataRoute } from 'next';
import { getConfig } from '@/server/config';

export default function robots(): MetadataRoute.Robots {
  const origin = getConfig().origin;
  return { rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/device'] }, ...(origin && { sitemap: `${origin}/sitemap.xml` }) };
}
