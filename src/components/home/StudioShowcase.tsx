'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/Icon';

/** Pictures come from scripts/capture-studio.mjs, which photographs /create. */
const STEPS = [
  { key: 'token', name: 'Token', does: 'Name a new token, or attach an agent to one you created.', alt: 'The Token step: name Lyra, symbol LYRA, a description, and a place for the token image.' },
  { key: 'agent', name: 'Agent', does: 'Write its instructions and notes, then test it beside them.', alt: 'The Agent step: a role, instructions and two notes on the left, and a test panel that offers to download the model on the right.' },
  { key: 'review', name: 'Review', does: 'Read everything that becomes public.', alt: 'The Review step: every public field of the Lyra draft, with its size and SHA-256 digest.' },
] as const;
const DESKTOP = { width: 1440, height: 772 };
const PHONE = { width: 390, height: 716 };

/** Three real steps as three sheets. The chosen one comes to the front and the last one goes to the back. */
export function StudioShowcase() {
  const [{ front, leaving }, setSheets] = useState<{ front: number; leaving: number | null }>({ front: 0, leaving: null });
  const show = (i: number) => setSheets((s) => (s.front === i ? s : { front: i, leaving: s.front }));

  return (
    <section className="home-section showcase" aria-labelledby="showcase-title">
      <div className="showcase-top">
        <h2 id="showcase-title" className="home-title">Build one <br /><em>in three steps</em></h2>
        <div className="showcase-go">
          <p>This is the Studio with the Lyra example open. Choose a step to look inside.</p>
          <Link href="/create" className="btn btn-primary">Create an agent<Icon name="arrow" /></Link>
        </div>
      </div>
      <div className="showcase-stage">
        <div className="showcase-stack">
          {STEPS.map((step, i) => {
            const depth = (i - front + STEPS.length) % STEPS.length;
            const picture = `/home/studio-${step.key}`;
            return (
              <div key={step.key} className="showcase-sheet" data-depth={depth} data-step={step.key} data-leaving={leaving === i || undefined}>
                <h3><button type="button" aria-expanded={depth === 0} aria-controls={`showcase-${step.key}`} onClick={() => show(i)}>{step.name}</button></h3>
                <div id={`showcase-${step.key}`} className="showcase-page" inert={depth !== 0}>
                  <p>{step.does}</p>
                  <picture>
                    <source media="(max-width: 640px)" type="image/avif" srcSet={`${picture}-phone-780.avif`} {...PHONE} />
                    <source media="(max-width: 640px)" type="image/webp" srcSet={`${picture}-phone-780.webp`} {...PHONE} />
                    <source type="image/avif" srcSet={`${picture}-desktop-1440.avif 1440w, ${picture}-desktop-2880.avif 2880w`} sizes="(max-width: 1454px) 88vw, 1280px" />
                    <img src={`${picture}-desktop-1440.webp`} {...DESKTOP} loading="lazy" decoding="async" alt={step.alt} />
                  </picture>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
