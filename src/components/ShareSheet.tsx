'use client';

import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import type { Agent } from '@/lib/agent';
import { CARD, cardFile, drawCard } from '@/lib/share-card';
import { Icon } from './Icon';
import { useRuntime } from './Runtime';

/** The site also answers on its host's own address. A link that is passed on names the real one, as the page does. */
function siteOrigin() {
  const named = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  return named && location.protocol === 'https:' ? new URL(named).origin : location.origin;
}

/** The agent's card, drawn in this tab from its public details, and the link to its page. */
export function ShareSheet({ agent, open, onOpenChange }: { agent: Agent; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay fade" />
        <Dialog.Content className="sheet share-sheet rise"><Card agent={agent} /></Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Card({ agent }: { agent: Agent }) {
  const { manifest } = agent;
  const { notify } = useRuntime();
  const url = `${siteOrigin()}${agent.href}`;
  const address = url.replace(/^https?:\/\//, '');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    const el = canvas.current!;
    drawCard(el, agent, address).then(() => cardFile(el, agent)).then((f) => live && setFile(f), () => live && setFile('failed'));
    return () => { live = false; };
  }, [agent, address]);
  const image = file instanceof File ? file : null;

  const save = () => {
    if (!image) return;
    const href = URL.createObjectURL(image);
    const a = Object.assign(document.createElement('a'), { href, download: image.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    notify('Image saved');
  };
  const copy = () => void navigator.clipboard.writeText(url).then(() => notify('Link copied. It does not include your chat.'), () => notify('Copying was blocked by the browser'));
  const parts: ShareData = { title: manifest.name, url, ...(image && { files: [image] }) };
  const native = typeof navigator.canShare === 'function' && matchMedia('(pointer: coarse)').matches && navigator.canShare(parts);
  return (
    <>
      <div className="share-card" data-ready={image ? '' : undefined}>
        <canvas ref={canvas} width={CARD.width} height={CARD.height} role="img" aria-label={`Card for ${manifest.name}: its mark with threads running through it, its name, ticker and ${manifest.mint ? 'mint address' : 'page address'}`} />
        {file === 'failed' && <p className="notice warn">This browser couldn’t draw the card. The link still works.</p>}
      </div>
      <div className="share-side">
        <div className="source-head"><Dialog.Title>Share {manifest.name}</Dialog.Title><Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close"><Icon name="close" /></button></Dialog.Close></div>
        <Dialog.Description>{manifest.mint ? 'The mark is drawn from the mint. A token that copies the name gets a different mark.' : 'This mark was made for our example. A published agent’s mark is drawn from its mint.'}</Dialog.Description>
        <p className="share-address mono">{address}</p>
        <div className="share-actions">
          {native && <button type="button" className="btn btn-primary" onClick={() => void navigator.share(parts).catch(() => {})}><Icon name="share" />Share</button>}
          <button type="button" className={native ? 'btn' : 'btn btn-primary'} disabled={!image} onClick={save}><Icon name="download" />Save image</button>
          <button type="button" className="btn" onClick={copy}><Icon name="copy" />Copy link</button>
        </div>
        <p className="field-hint">The card is drawn on this device. Neither the card nor the link includes your chat.</p>
      </div>
    </>
  );
}
