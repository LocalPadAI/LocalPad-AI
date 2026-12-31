import Link from 'next/link';
import { HomeHero } from '@/components/HomeHero';
import { Closing } from '@/components/home/Closing';
import { Marks } from '@/components/home/Marks';
import { NotePad } from '@/components/home/NotePad';
import { RequestMonitor } from '@/components/home/RequestMonitor';
import { StudioShowcase } from '@/components/home/StudioShowcase';
import { UnderTheHood } from '@/components/home/UnderTheHood';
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
      <NotePad />
      <Marks />
      <StudioShowcase />
      <RequestMonitor />
      <UnderTheHood />
      <Closing />
      <SiteFooter />
    </>
  );
}
