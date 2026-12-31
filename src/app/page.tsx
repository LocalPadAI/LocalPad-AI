import Link from 'next/link';
import { HomeHero } from '@/components/HomeHero';
import { BuiltWith } from '@/components/home/BuiltWith';
import { Closing } from '@/components/home/Closing';
import { Marks } from '@/components/home/Marks';
import { NotePad } from '@/components/home/NotePad';
import { RequestMonitor } from '@/components/home/RequestMonitor';
import { StudioShowcase } from '@/components/home/StudioShowcase';
import { Icon } from '@/components/Icon';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { ThreadField } from '@/components/ThreadField';

export default function Home() {
  return (
    <>
      <div className="hero">
        <ThreadField />
        <SiteHeader />
        <main id="main" className="hero-main"><HomeHero /></main>
        <div className="hero-foot">
          <p className="mono">LocalPad <span aria-hidden="true">/</span> Solana</p>
          <Link href="/device">Browser compatibility<Icon name="arrow-out" size={14} /></Link>
        </div>
      </div>
      <BuiltWith />
      <NotePad />
      <Marks />
      <StudioShowcase />
      <RequestMonitor />
      <Closing />
      <SiteFooter />
    </>
  );
}
