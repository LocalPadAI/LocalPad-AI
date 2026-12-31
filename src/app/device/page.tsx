import type { Metadata } from 'next';
import { DeviceSettings } from '@/components/discover/guide/DeviceSettings';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export const metadata: Metadata = { title: 'Device settings', description: 'Check whether this browser can run LocalPad agents, and remove the model or anything else kept here.' };

export default function DevicePage() {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" /><div className="wrap device"><DeviceSettings /></div></main>
      <SiteFooter />
    </>
  );
}
