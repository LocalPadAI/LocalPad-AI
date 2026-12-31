import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { AnswerRecord } from '@/components/proof/AnswerTest';
import { ProofRecord } from '@/components/proof/ProofRecord';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import answers from '@/lib/answer-test.json';
import { CHECKS } from '@/lib/checks';

export const metadata: Metadata = { title: 'Proof', description: 'Three tests of LocalPad that you can run yourself, our own results, and a list of what we haven’t tested.' };

export default async function ProofPage() {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3100';
  const origin = `${h.get('x-forwarded-proto')?.split(',')[0] ?? 'http'}://${host}`;
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" /><ProofRecord checks={CHECKS} answers={answers as AnswerRecord} origin={origin} /></main>
      <SiteFooter />
    </>
  );
}
