import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { CommandPalette } from '@/components/CommandPalette';
import { Reveal } from '@/components/Reveal';
import { RuntimeProvider } from '@/components/Runtime';
import { getConfig } from '@/server/config';
import '@/styles/base.css';
import '@/styles/threads.css';
import '@/styles/shell.css';
import '@/styles/home.css';
import '@/styles/home-built.css';
import '@/styles/home-note-pad.css';
import '@/styles/home-marks.css';
import '@/styles/home-studio-showcase.css';
import '@/styles/home-request-monitor.css';
import '@/styles/technology.css';
import '@/styles/home-closing.css';
import '@/styles/reveal.css';
import '@/styles/run.css';
import '@/styles/runtime.css';
import '@/styles/agent.css';
import '@/styles/discover.css';
import '@/styles/studio.css';
import '@/styles/guide.css';
import '@/styles/proof.css';
import '@/styles/site-info.css';

const geist = localFont({ src: '../fonts/Geist-Variable.woff2', weight: '100 900', variable: '--font-geist', display: 'swap', adjustFontFallback: 'Arial' });
const mono = localFont({ src: '../fonts/GeistMono-Variable.woff2', weight: '100 900', variable: '--font-geist-mono', display: 'swap', preload: false });
// Only for lines quoted word for word from a note.
const gelasio = localFont({ src: '../fonts/gelasio-latin-400-italic.woff2', style: 'italic', weight: '400', variable: '--font-gelasio', display: 'swap', preload: false, adjustFontFallback: 'Times New Roman' });

const description = 'AI agents for Solana tokens that answer inside your browser. Try four examples, or publish an agent for a Pump token you created. Launching new tokens isn’t open yet.';
export const metadata: Metadata = {
  metadataBase: new URL(getConfig().origin ?? 'http://localhost:3100'),
  title: { default: 'LocalPad: Private AI agents for Solana tokens', template: '%s · LocalPad' },
  description,
  // The site also answers on its Vercel address, so each page names the real one.
  alternates: { canonical: './' },
  // No title or description here, so that each page shares its own.
  openGraph: { siteName: 'LocalPad', type: 'website' },
  twitter: { card: 'summary_large_image', site: '@LocalPadAI' },
};
export const viewport: Viewport = { themeColor: '#ffffff', colorScheme: 'light', viewportFit: 'cover', interactiveWidget: 'resizes-content' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await headers(); // the CSP nonce is per request, so every page renders per request
  return (
    <html lang="en" className={`${geist.variable} ${mono.variable} ${gelasio.variable}`} data-build={process.env.LOCALPAD_BUILD} data-engine={process.env.LOCALPAD_TEST_ENGINE && process.env.LOCALPAD_ENGINE === 'simulated' ? 'simulated' : undefined}>
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <RuntimeProvider>
          {children}
          <CommandPalette />
          <Reveal />
        </RuntimeProvider>
      </body>
    </html>
  );
}
